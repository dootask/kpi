package ssrf

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestValidateURLBlocksSSRF(t *testing.T) {
	blocked := []string{
		"",
		"file:///etc/passwd",
		"ftp://example.com/feed.xml",
		"gopher://127.0.0.1:6379/_INFO",
		"javascript:alert(1)",
		"http://localhost/rss.xml",
		"http://sub.localhost/rss.xml",
		"http://127.0.0.1/rss.xml",
		"http://127.0.0.2:8080/rss.xml",
		"http://[::1]/rss.xml",
		"http://10.0.0.5/internal.xml",
		"http://172.16.10.2/feed.xml",
		"http://192.168.1.100/feed.xml",
		"http://169.254.169.254/latest/meta-data/",
		"http://[fe80::1]/feed.xml",
		"http://[fc00::1]/feed.xml",
		"http://metadata.google.internal/computeMetadata/v1/",
		"http://service.local/feed.xml",
		"https://admin:secret@example.com/feed.xml",
		"https://token@example.com/feed.xml",
		"https://example.com:22/ssh",
	}

	for _, u := range blocked {
		if _, err := ValidateURL(u); err == nil {
			t.Errorf("expected ValidateURL(%q) to fail, but it succeeded", u)
		}
	}

	allowed := []string{
		"https://blog.golang.org/feed.atom",
		"http://example.org/rss.xml",
		"https://feeds.example.com:8443/json",
	}
	for _, u := range allowed {
		if _, err := ValidateURL(u); err != nil {
			t.Errorf("expected ValidateURL(%q) to succeed, got: %v", u, err)
		}
	}
}

func TestIsBlockedIP(t *testing.T) {
	cases := []struct {
		ip      string
		blocked bool
	}{
		{"127.0.0.1", true},
		{"10.1.2.3", true},
		{"172.20.1.1", true},
		{"192.168.0.1", true},
		{"169.254.169.254", true},
		{"100.64.0.1", true},
		{"0.0.0.0", true},
		{"::1", true},
		{"fe80::1", true},
		{"fc00::1", true},
		{"::ffff:127.0.0.1", true},
		{"::ffff:10.0.0.1", true},
		{"1.1.1.1", false},
		{"8.8.8.8", false},
		{"2606:4700:4700::1111", false},
	}
	for _, tc := range cases {
		ip := net.ParseIP(tc.ip)
		if got := IsBlockedIP(ip); got != tc.blocked {
			t.Errorf("IsBlockedIP(%s) = %v, want %v", tc.ip, got, tc.blocked)
		}
	}
}

func TestRedirectToInternalBlocked(t *testing.T) {
	// Test that CheckRedirect blocks redirecting from a public-looking URL to loopback/metadata
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://169.254.169.254/latest/meta-data/", http.StatusFound)
	}))
	defer ts.Close()

	// Use SafeFetcher with a custom resolver for a fake public hostname that routes to httptest only for initial check,
	// while CheckRedirect still strictly calls ValidateURL on every hop!
	fetcher := NewSafeFetcher()
	req, _ := http.NewRequest(http.MethodGet, "http://169.254.169.254/latest/meta-data/", nil)
	via := []*http.Request{{}}
	if err := fetcher.client.CheckRedirect(req, via); err == nil {
		t.Fatalf("expected redirect to metadata IP to be blocked")
	}

	reqLocal, _ := http.NewRequest(http.MethodGet, "http://127.0.0.1:8080/secret", nil)
	if err := fetcher.client.CheckRedirect(reqLocal, via); err == nil {
		t.Fatalf("expected redirect to loopback IP to be blocked")
	}

	// Verify Fetch directly rejects httptest loopback URL
	if _, err := fetcher.Fetch(context.Background(), FetchRequest{URL: ts.URL}); err == nil {
		t.Fatalf("expected SafeFetcher.Fetch(%s) to reject loopback address", ts.URL)
	}
}

func TestParseRetryAfter(t *testing.T) {
	if d := ParseRetryAfter("120"); d != 120*time.Second {
		t.Fatalf("expected 120s, got %v", d)
	}
	future := time.Now().UTC().Add(5 * time.Minute).Format(http.TimeFormat)
	if d := ParseRetryAfter(future); d < 4*time.Minute || d > 6*time.Minute {
		t.Fatalf("expected ~5m for HTTP-date Retry-After, got %v", d)
	}
}
