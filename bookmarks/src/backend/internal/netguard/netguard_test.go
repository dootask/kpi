package netguard

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"sync/atomic"
	"testing"
	"time"
)

func TestValidateIP(t *testing.T) {
	blocked := []string{
		"0.0.0.0",
		"127.0.0.1",
		"127.255.255.254",
		"10.0.0.1",
		"10.255.255.255",
		"172.16.0.1",
		"172.31.255.254",
		"192.168.0.1",
		"192.168.1.100",
		"169.254.169.254", // AWS/GCP/Azure metadata
		"169.254.0.1",
		"100.64.0.1",      // CGNAT
		"100.100.100.200", // Alibaba Cloud metadata
		"224.0.0.1",       // Multicast
		"255.255.255.255",
		"::",
		"::1",
		"::ffff:127.0.0.1",       // IPv4-mapped loopback
		"::ffff:169.254.169.254", // IPv4-mapped metadata
		"::ffff:10.0.0.5",        // IPv4-mapped RFC1918
		"fc00::1",                // ULA
		"fd12:3456::1",           // ULA
		"fe80::1",                // Link-local
		"ff02::1",                // Multicast
	}
	for _, s := range blocked {
		addr := netip.MustParseAddr(s)
		if err := ValidateIP(addr); err == nil {
			t.Errorf("expected IP %s to be blocked, got nil", s)
		}
	}

	allowed := []string{
		"1.1.1.1",
		"8.8.8.8",
		"93.184.216.34",
		"2606:2800:220:1:248:1893:25c8:1946",
	}
	for _, s := range allowed {
		addr := netip.MustParseAddr(s)
		if err := ValidateIP(addr); err != nil {
			t.Errorf("expected public IP %s to be allowed, got error: %v", s, err)
		}
	}
}

func TestValidateURL(t *testing.T) {
	blockedURLs := []string{
		"",
		"ftp://example.com/file",
		"file:///etc/passwd",
		"javascript:alert(1)",
		"http://localhost:8080/admin",
		"http://sub.localhost/secret",
		"http://service.local/api",
		"http://metadata.google.internal/computeMetadata/v1/",
		"http://127.0.0.1/internal",
		"http://[::1]:3000/",
		"http://169.254.169.254/latest/meta-data/",
		"http://192.168.1.1/router",
		"http://10.0.0.5/db",
	}
	for _, u := range blockedURLs {
		if _, err := ValidateURL(u); err == nil {
			t.Errorf("expected URL %q to be blocked, got nil", u)
		}
	}

	okURLs := []string{
		"https://example.com/docs",
		"http://93.184.216.34/index.html",
		"https://github.com/dootask",
	}
	for _, u := range okURLs {
		if _, err := ValidateURL(u); err != nil {
			t.Errorf("expected URL %q to be allowed, got error: %v", u, err)
		}
	}
}

type mockResolver struct {
	fn func(ctx context.Context, host string) ([]net.IPAddr, error)
}

func (m mockResolver) LookupIPAddr(ctx context.Context, host string) ([]net.IPAddr, error) {
	return m.fn(ctx, host)
}

func TestDNSRebindingBlockedAtDialTime(t *testing.T) {
	var calls atomic.Int32
	resolver := mockResolver{
		fn: func(_ context.Context, host string) ([]net.IPAddr, error) {
			n := calls.Add(1)
			if n == 1 {
				// First resolution (e.g. pre-flight check) returns public IP
				return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
			}
			// Second resolution (at DialContext time) rebinds to loopback
			return []net.IPAddr{{IP: net.ParseIP("127.0.0.1")}}, nil
		},
	}

	ctx := context.Background()
	// Pre-flight passes
	if _, err := ResolveAndValidate(ctx, resolver, "rebind.example.com"); err != nil {
		t.Fatalf("expected pre-flight public IP to pass, got %v", err)
	}

	// Safe HTTP client dials using resolver -> second lookup hits 127.0.0.1 -> MUST block!
	client := NewSafeHTTPClient(ClientOptions{
		Timeout:  2 * time.Second,
		Resolver: resolver,
	})
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "http://rebind.example.com/", nil)
	resp, err := client.Do(req)
	if resp != nil {
		resp.Body.Close()
	}
	if err == nil {
		t.Fatal("expected DNS rebinding connection to be blocked, got nil")
	}
	if !errors.Is(err, ErrBlockedIP) {
		t.Fatalf("expected ErrBlockedIP on DNS rebinding, got: %v", err)
	}
}

func TestRedirectPolicyBlocksPrivateHopAndTooManyHops(t *testing.T) {
	resolver := mockResolver{
		fn: func(_ context.Context, host string) ([]net.IPAddr, error) {
			if host == "evil-internal.example.com" {
				return []net.IPAddr{{IP: net.ParseIP("10.0.0.8")}}, nil
			}
			return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
		},
	}

	client := NewSafeHTTPClient(ClientOptions{
		MaxRedirects: 5,
		Resolver:     resolver,
	})

	// 1. Redirect to domain resolving to RFC1918 IP must be rejected by CheckRedirect
	req1, _ := http.NewRequest(http.MethodGet, "https://evil-internal.example.com/secret", nil)
	err := client.CheckRedirect(req1, []*http.Request{req1})
	if !errors.Is(err, ErrBlockedIP) {
		t.Fatalf("expected redirect to RFC1918 host to fail with ErrBlockedIP, got: %v", err)
	}

	// 2. Redirect to loopback literal must be rejected
	req2, _ := http.NewRequest(http.MethodGet, "http://127.0.0.1:8080/admin", nil)
	err = client.CheckRedirect(req2, []*http.Request{req2})
	if !errors.Is(err, ErrBlockedIP) {
		t.Fatalf("expected redirect to loopback literal to fail with ErrBlockedIP, got: %v", err)
	}

	// 3. Exceeding max 5 redirects must be rejected
	req3, _ := http.NewRequest(http.MethodGet, "https://safe.example.com/step6", nil)
	via := make([]*http.Request, 5)
	err = client.CheckRedirect(req3, via)
	if !errors.Is(err, ErrTooManyRedirects) {
		t.Fatalf("expected 6th hop to fail with ErrTooManyRedirects, got: %v", err)
	}
}
