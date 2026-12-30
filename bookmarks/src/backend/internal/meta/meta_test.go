package meta

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/andybalholm/brotli"
	"github.com/dootask/bookmarks/internal/netguard"
	"golang.org/x/text/encoding/simplifiedchinese"
)

func TestParseHTMLMetadata(t *testing.T) {
	rawHTML := `<!doctype html>
<html>
<head>
  <title>Fallback Title</title>
  <meta property="og:title" content="Team Portal &amp; Docs">
  <meta name="description" content="Standard meta description">
  <meta property="og:description" content="OpenGraph detailed summary">
  <meta property="og:image" content="/static/cover.png">
  <link rel="shortcut icon" href="/old.ico">
  <link rel="icon" href="/assets/icon-32.png">
</head>
<body><h1>Hello</h1></body>
</html>`

	base, _ := url.Parse("https://docs.example.com/guide/intro")
	m := ParseHTMLMetadata(rawHTML, base)

	if m.Title != "Team Portal & Docs" {
		t.Errorf("unexpected title: %q", m.Title)
	}
	if m.Description != "OpenGraph detailed summary" {
		t.Errorf("unexpected description: %q", m.Description)
	}
	if m.OGImage != "https://docs.example.com/static/cover.png" {
		t.Errorf("unexpected og_image: %q", m.OGImage)
	}
	if m.Favicon != "https://docs.example.com/assets/icon-32.png" {
		t.Errorf("unexpected favicon: %q", m.Favicon)
	}
}

func TestParseHTMLMetadataStripsUnsafeSchemes(t *testing.T) {
	rawHTML := `<html><head>
		<title>Unsafe</title>
		<meta property="og:image" content="javascript:alert(1)">
		<link rel="icon" href="data:image/svg+xml,<svg/>">
	</head></html>`
	base, _ := url.Parse("https://example.com/")
	m := ParseHTMLMetadata(rawHTML, base)
	if m.OGImage != "" {
		t.Errorf("expected unsafe og:image to be stripped, got %q", m.OGImage)
	}
	if m.Favicon != "https://example.com/favicon.ico" {
		t.Errorf("expected fallback favicon, got %q", m.Favicon)
	}
}

func TestFetcherDecompressionAndGBKCharset(t *testing.T) {
	gbkTitle := "团队书签测试页面"
	gbkDesc := "中文 GB18030 编码自动转换为 UTF-8"
	utf8HTML := `<!doctype html><html><head><meta charset="gbk"><title>` + gbkTitle + `</title><meta name="description" content="` + gbkDesc + `"></head><body>ok</body></html>`
	gbkBytes, err := simplifiedchinese.GB18030.NewEncoder().Bytes([]byte(utf8HTML))
	if err != nil {
		t.Fatalf("encode gbk failed: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/gzip-gbk", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=gbk")
		w.Header().Set("Content-Encoding", "gzip")
		var buf bytes.Buffer
		gw := gzip.NewWriter(&buf)
		_, _ = gw.Write(gbkBytes)
		_ = gw.Close()
		_, _ = w.Write(buf.Bytes())
	})
	mux.HandleFunc("/brotli", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Encoding", "br")
		var buf bytes.Buffer
		bw := brotli.NewWriter(&buf)
		_, _ = bw.Write([]byte(`<html><head><title>Brotli OK</title><meta property="og:description" content="Compressed with br"></head></html>`))
		_ = bw.Close()
		_, _ = w.Write(buf.Bytes())
	})
	mux.HandleFunc("/deflate-zlib", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Encoding", "deflate")
		var buf bytes.Buffer
		zw := zlib.NewWriter(&buf)
		_, _ = zw.Write([]byte(`<html><head><title>Deflate Zlib OK</title></head></html>`))
		_ = zw.Close()
		_, _ = w.Write(buf.Bytes())
	})
	mux.HandleFunc("/deflate-raw", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Encoding", "deflate")
		var buf bytes.Buffer
		fw, _ := flate.NewWriter(&buf, flate.DefaultCompression)
		_, _ = fw.Write([]byte(`<html><head><title>Deflate Raw OK</title></head></html>`))
		_ = fw.Close()
		_, _ = w.Write(buf.Bytes())
	})

	ts := httptest.NewServer(mux)
	defer ts.Close()

	// Use custom transport with DisableCompression=true so our Fetcher handles decompression directly
	client := &http.Client{Transport: &http.Transport{DisableCompression: true}}
	fetcher := NewFetcherWithClient(client, true)
	ctx := context.Background()

	// 1. gzip + GBK
	m1, err := fetcher.Fetch(ctx, ts.URL+"/gzip-gbk")
	if err != nil {
		t.Fatalf("gzip-gbk fetch failed: %v", err)
	}
	if m1.Title != gbkTitle || m1.Description != gbkDesc {
		t.Errorf("GBK decode mismatch: got title=%q desc=%q", m1.Title, m1.Description)
	}

	// 2. brotli
	m2, err := fetcher.Fetch(ctx, ts.URL+"/brotli")
	if err != nil {
		t.Fatalf("brotli fetch failed: %v", err)
	}
	if m2.Title != "Brotli OK" || m2.Description != "Compressed with br" {
		t.Errorf("brotli mismatch: %+v", m2)
	}

	// 3. deflate (zlib)
	m3, err := fetcher.Fetch(ctx, ts.URL+"/deflate-zlib")
	if err != nil {
		t.Fatalf("deflate-zlib fetch failed: %v", err)
	}
	if m3.Title != "Deflate Zlib OK" {
		t.Errorf("deflate-zlib mismatch: %+v", m3)
	}

	// 4. deflate (raw)
	m4, err := fetcher.Fetch(ctx, ts.URL+"/deflate-raw")
	if err != nil {
		t.Fatalf("deflate-raw fetch failed: %v", err)
	}
	if m4.Title != "Deflate Raw OK" {
		t.Errorf("deflate-raw mismatch: %+v", m4)
	}
}

func TestProductionFetcherBlocksSSRF(t *testing.T) {
	f := NewFetcher(nil)
	ctx := context.Background()

	targets := []string{
		"http://127.0.0.1:8080/secret",
		"http://[::1]:3000/",
		"http://169.254.169.254/latest/meta-data/",
		"http://192.168.1.1/",
		"http://localhost/admin",
	}
	for _, target := range targets {
		_, err := f.Fetch(ctx, target)
		if err == nil {
			t.Errorf("expected SSRF target %s to be blocked", target)
			continue
		}
		if !errors.Is(err, netguard.ErrBlockedIP) && !errors.Is(err, netguard.ErrBlockedHost) {
			t.Errorf("expected blocked SSRF error for %s, got: %v", target, err)
		}
	}
}
