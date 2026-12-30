package meta

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/andybalholm/brotli"
	"github.com/dootask/bookmarks/internal/model"
	"github.com/dootask/bookmarks/internal/netguard"
	"golang.org/x/net/html"
	"golang.org/x/net/html/charset"
	"golang.org/x/text/transform"
)

const (
	maxRawBodyBytes          = 2 * 1024 * 1024 // 2 MiB compressed cap
	maxDecompressedBodyBytes = 2 * 1024 * 1024 // 2 MiB decompressed cap
	userAgent                = "Mozilla/5.0 (compatible; TeamBookmarksBot/1.0)"
)

type Fetcher struct {
	client          *http.Client
	resolver        netguard.IPResolver
	skipURLValidate bool
}

func NewFetcher(resolver netguard.IPResolver) *Fetcher {
	return &Fetcher{
		client: netguard.NewSafeHTTPClient(netguard.ClientOptions{
			Timeout:            12 * time.Second,
			MaxRedirects:       netguard.DefaultMaxRedirects,
			DisableCompression: true,
			Resolver:           resolver,
		}),
		resolver: resolver,
	}
}

// NewFetcherWithClient is intended for unit tests exercising decompression, charset,
// and HTML parsing against local mock servers.
func NewFetcherWithClient(client *http.Client, skipURLValidate bool) *Fetcher {
	return &Fetcher{
		client:          client,
		skipURLValidate: skipURLValidate,
	}
}

func (f *Fetcher) Fetch(ctx context.Context, rawURL string) (*model.FetchedMeta, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return nil, netguard.ErrInvalidURL
	}
	if !strings.Contains(trimmed, "://") {
		trimmed = "https://" + trimmed
	}

	var parsed *url.URL
	var err error
	if f.skipURLValidate {
		parsed, err = url.Parse(trimmed)
		if err != nil || parsed.Host == "" {
			return nil, netguard.ErrInvalidURL
		}
	} else {
		parsed, err = netguard.ValidateURL(trimmed)
		if err != nil {
			return nil, err
		}
		if _, err := netguard.ResolveAndValidate(ctx, f.resolver, parsed.Hostname()); err != nil {
			return nil, err
		}
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
	req.Header.Set("Accept-Encoding", "br, gzip, deflate")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")

	resp, err := f.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	finalURL := parsed
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL
	}

	// Read raw body with size limit
	rawBytes, err := readDecompressed(resp.Body, resp.Header.Get("Content-Encoding"))
	if err != nil {
		return nil, fmt.Errorf("decode response body: %w", err)
	}

	contentType := resp.Header.Get("Content-Type")
	utf8HTML, detectedCharset := decodeToUTF8(rawBytes, contentType)

	meta := ParseHTMLMetadata(utf8HTML, finalURL)
	meta.URL = parsed.String()
	meta.FinalURL = finalURL.String()
	meta.Charset = detectedCharset
	meta.HTTPStatus = resp.StatusCode
	if meta.Title == "" {
		meta.Title = finalURL.Hostname()
	}
	return meta, nil
}

func readDecompressed(body io.Reader, contentEncoding string) ([]byte, error) {
	limitedRaw := io.LimitReader(body, maxRawBodyBytes)
	enc := strings.ToLower(strings.TrimSpace(contentEncoding))
	// Take the last/primary encoding if comma-separated
	if idx := strings.LastIndex(enc, ","); idx >= 0 {
		enc = strings.TrimSpace(enc[idx+1:])
	}

	switch enc {
	case "", "identity":
		return io.ReadAll(io.LimitReader(limitedRaw, maxDecompressedBodyBytes))
	case "gzip", "x-gzip":
		gr, err := gzip.NewReader(limitedRaw)
		if err != nil {
			return nil, err
		}
		defer gr.Close()
		return io.ReadAll(io.LimitReader(gr, maxDecompressedBodyBytes))
	case "br":
		br := brotli.NewReader(limitedRaw)
		return io.ReadAll(io.LimitReader(br, maxDecompressedBodyBytes))
	case "deflate":
		raw, err := io.ReadAll(limitedRaw)
		if err != nil {
			return nil, err
		}
		// RFC 7230 deflate is zlib-wrapped, but some servers send raw flate.
		if zr, err := zlib.NewReader(bytes.NewReader(raw)); err == nil {
			defer zr.Close()
			if out, readErr := io.ReadAll(io.LimitReader(zr, maxDecompressedBodyBytes)); readErr == nil {
				return out, nil
			}
		}
		fr := flate.NewReader(bytes.NewReader(raw))
		defer fr.Close()
		out, err := io.ReadAll(io.LimitReader(fr, maxDecompressedBodyBytes))
		if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
			return nil, err
		}
		return out, nil
	default:
		return io.ReadAll(io.LimitReader(limitedRaw, maxDecompressedBodyBytes))
	}
}

func decodeToUTF8(raw []byte, contentType string) (string, string) {
	if len(raw) == 0 {
		return "", "utf-8"
	}
	sample := raw
	if len(sample) > 4096 {
		sample = sample[:4096]
	}
	enc, name, _ := charset.DetermineEncoding(sample, contentType)
	if enc == nil {
		return string(raw), "utf-8"
	}
	reader := transform.NewReader(bytes.NewReader(raw), enc.NewDecoder())
	decoded, err := io.ReadAll(io.LimitReader(reader, maxDecompressedBodyBytes*2))
	if err != nil {
		return string(raw), name
	}
	if name == "" {
		name = "utf-8"
	}
	return string(decoded), name
}

// ParseHTMLMetadata extracts title, description, OG image, site name, and favicon from UTF-8 HTML.
func ParseHTMLMetadata(htmlStr string, baseURL *url.URL) *model.FetchedMeta {
	result := &model.FetchedMeta{}
	doc, err := html.Parse(strings.NewReader(htmlStr))
	if err != nil {
		if baseURL != nil {
			result.Favicon = defaultFavicon(baseURL)
		}
		return result
	}

	var (
		htmlTitle   string
		ogTitle     string
		twTitle     string
		metaDesc    string
		ogDesc      string
		twDesc      string
		ogImage     string
		twImage     string
		ogSiteName  string
		iconHref    string
		iconScore   int
	)

	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			switch strings.ToLower(n.Data) {
			case "title":
				if htmlTitle == "" && n.FirstChild != nil && n.FirstChild.Type == html.TextNode {
					htmlTitle = cleanText(n.FirstChild.Data)
				}
			case "meta":
				name := strings.ToLower(strings.TrimSpace(getAttr(n, "name")))
				prop := strings.ToLower(strings.TrimSpace(getAttr(n, "property")))
				content := cleanText(getAttr(n, "content"))
				if content != "" {
					switch {
					case prop == "og:title" && ogTitle == "":
						ogTitle = content
					case (name == "twitter:title" || prop == "twitter:title") && twTitle == "":
						twTitle = content
					case prop == "og:description" && ogDesc == "":
						ogDesc = content
					case (name == "twitter:description" || prop == "twitter:description") && twDesc == "":
						twDesc = content
					case name == "description" && metaDesc == "":
						metaDesc = content
					case (prop == "og:image" || prop == "og:image:secure_url") && ogImage == "":
						ogImage = content
					case (name == "twitter:image" || prop == "twitter:image") && twImage == "":
						twImage = content
					case prop == "og:site_name" && ogSiteName == "":
						ogSiteName = content
					}
				}
			case "link":
				rel := strings.ToLower(strings.TrimSpace(getAttr(n, "rel")))
				href := strings.TrimSpace(getAttr(n, "href"))
				if href != "" && rel != "" {
					score := scoreIconRel(rel)
					if score > iconScore {
						iconScore = score
						iconHref = href
					}
				}
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(doc)

	result.Title = firstNonEmpty(ogTitle, htmlTitle, twTitle)
	result.Description = firstNonEmpty(ogDesc, metaDesc, twDesc)
	result.SiteName = ogSiteName

	if img := firstNonEmpty(ogImage, twImage); img != "" {
		result.OGImage = resolveSafeAssetURL(img, baseURL)
	}
	if iconHref != "" {
		result.Favicon = resolveSafeAssetURL(iconHref, baseURL)
	}
	if result.Favicon == "" && baseURL != nil {
		result.Favicon = defaultFavicon(baseURL)
	}

	// Clamp lengths to keep UI tidy
	result.Title = truncateRunes(result.Title, 160)
	result.Description = truncateRunes(result.Description, 400)
	return result
}

func scoreIconRel(rel string) int {
	tokens := strings.Fields(rel)
	hasIcon := false
	hasShortcut := false
	hasApple := false
	for _, t := range tokens {
		switch t {
		case "icon":
			hasIcon = true
		case "shortcut":
			hasShortcut = true
		case "apple-touch-icon", "apple-touch-icon-precomposed":
			hasApple = true
		}
	}
	if hasApple {
		return 3
	}
	if hasIcon && !hasShortcut {
		return 2
	}
	if hasIcon || hasShortcut {
		return 1
	}
	return 0
}

func getAttr(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if strings.EqualFold(a.Key, key) {
			return a.Val
		}
	}
	return ""
}

func cleanText(s string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(s)), " ")
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return strings.TrimSpace(string(r[:max]))
}

func resolveSafeAssetURL(raw string, base *url.URL) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	lower := strings.ToLower(trimmed)
	if strings.HasPrefix(lower, "javascript:") || strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "vbscript:") {
		return ""
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return ""
	}
	if base != nil {
		u = base.ResolveReference(u)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return ""
	}
	if u.Host == "" {
		return ""
	}
	return u.String()
}

func defaultFavicon(base *url.URL) string {
	if base == nil || base.Scheme == "" || base.Host == "" {
		return ""
	}
	return fmt.Sprintf("%s://%s/favicon.ico", base.Scheme, base.Host)
}
