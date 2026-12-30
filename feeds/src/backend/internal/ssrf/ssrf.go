package ssrf

import (
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	MaxRedirects        = 5
	MaxCompressedBytes  = 4 * 1024 * 1024  // 4 MB
	MaxDecompressedSize = 8 * 1024 * 1024  // 8 MB
	DefaultTimeout      = 15 * time.Second
	MaxPerHostInflight  = 2
	UserAgent           = "TeamFeedsRadar/0.1.0 (+https://feeds.local/bot)"
)

var (
	ErrBlockedScheme     = errors.New("only http and https URLs are permitted")
	ErrBlockedUserinfo   = errors.New("URLs containing embedded user credentials are not permitted")
	ErrBlockedHost       = errors.New("host is not permitted by outbound policy")
	ErrBlockedIP         = errors.New("target IP address is in a blocked private, loopback, or link-local range")
	ErrTooManyRedirects  = errors.New("exceeded maximum redirect limit")
	ErrResponseTooLarge  = errors.New("feed response exceeded maximum size budget")
)

var blockedCIDRs []netip.Prefix

func init() {
	cidrs := []string{
		"0.0.0.0/8",          // Unspecified / current network
		"10.0.0.0/8",         // RFC1918 private
		"100.64.0.0/10",      // CGNAT
		"127.0.0.0/8",        // Loopback
		"169.254.0.0/16",     // Link-local / cloud metadata
		"172.16.0.0/12",      // RFC1918 private
		"192.0.0.0/24",       // IETF protocol assignments
		"192.0.2.0/24",       // TEST-NET-1
		"192.168.0.0/16",     // RFC1918 private
		"198.18.0.0/15",      // Benchmarking
		"198.51.100.0/24",    // TEST-NET-2
		"203.0.113.0/24",     // TEST-NET-3
		"224.0.0.0/4",        // Multicast
		"240.0.0.0/4",        // Reserved / broadcast
		"::/128",             // Unspecified IPv6
		"::1/128",            // Loopback IPv6
		"fc00::/7",           // Unique local IPv6
		"fe80::/10",          // Link-local IPv6
		"ff00::/8",           // Multicast IPv6
		"2001:db8::/32",      // Documentation IPv6
		"100::/64",           // Discard-only IPv6
	}
	for _, c := range cidrs {
		blockedCIDRs = append(blockedCIDRs, netip.MustParsePrefix(c))
	}
}

// IsBlockedIP returns true if the IP is loopback, private, link-local, multicast, or reserved.
func IsBlockedIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return true
	}
	addr = addr.Unmap()
	if !addr.IsValid() {
		return true
	}
	if addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() {
		return true
	}
	for _, p := range blockedCIDRs {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}

// ValidateURL verifies scheme, absence of embedded credentials, hostname safety, and IP literal safety.
func ValidateURL(raw string) (*url.URL, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, fmt.Errorf("%w: empty URL", ErrBlockedHost)
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return nil, fmt.Errorf("invalid URL: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return nil, ErrBlockedScheme
	}
	if u.User != nil {
		return nil, ErrBlockedUserinfo
	}
	host := strings.TrimSpace(strings.ToLower(u.Hostname()))
	if host == "" {
		return nil, ErrBlockedHost
	}
	// Strip trailing dot in FQDN
	hostNoDot := strings.TrimSuffix(host, ".")
	if hostNoDot == "" ||
		hostNoDot == "localhost" ||
		strings.HasSuffix(hostNoDot, ".localhost") ||
		strings.HasSuffix(hostNoDot, ".local") ||
		strings.HasSuffix(hostNoDot, ".internal") ||
		strings.HasSuffix(hostNoDot, ".home.arpa") ||
		strings.HasSuffix(hostNoDot, ".localdomain") ||
		hostNoDot == "metadata" ||
		hostNoDot == "metadata.google.internal" {
		return nil, fmt.Errorf("%w: %s", ErrBlockedHost, host)
	}
	if ip := net.ParseIP(hostNoDot); ip != nil {
		if IsBlockedIP(ip) {
			return nil, fmt.Errorf("%w: %s", ErrBlockedIP, hostNoDot)
		}
	}
	if port := u.Port(); port != "" {
		pNum, err := strconv.Atoi(port)
		if err != nil || pNum < 1 || pNum > 65535 {
			return nil, fmt.Errorf("%w: invalid port", ErrBlockedHost)
		}
		if pNum != 80 && pNum != 443 && pNum != 8080 && pNum != 8443 {
			return nil, fmt.Errorf("%w: non-standard port %d blocked", ErrBlockedHost, pNum)
		}
	}
	return u, nil
}

type FetchRequest struct {
	URL          string
	ETag         string
	LastModified string
}

type FetchResponse struct {
	StatusCode   int
	Body         []byte
	ETag         string
	LastModified string
	ContentType  string
	RetryAfter   time.Duration
	FinalURL     string
}

type Fetcher interface {
	Fetch(ctx context.Context, req FetchRequest) (*FetchResponse, error)
}

type SafeFetcher struct {
	client       *http.Client
	resolver     func(ctx context.Context, host string) ([]net.IPAddr, error)
	hostSemsMu   sync.Mutex
	hostSems     map[string]chan struct{}
	skipIPCheck  bool // strictly false in production; only used internally by package tests if needed
}

func NewSafeFetcher() *SafeFetcher {
	f := &SafeFetcher{
		resolver: func(ctx context.Context, host string) ([]net.IPAddr, error) {
			return net.DefaultResolver.LookupIPAddr(ctx, host)
		},
		hostSems: make(map[string]chan struct{}),
	}
	dialer := &net.Dialer{
		Timeout:   8 * time.Second,
		KeepAlive: 30 * time.Second,
	}
	transport := &http.Transport{
		DisableCompression: true, // handle gzip explicitly with decompression budget
		MaxIdleConns:       32,
		IdleConnTimeout:    60 * time.Second,
		TLSHandshakeTimeout: 8 * time.Second,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			// Re-verify host & resolve DNS right before dialing to prevent DNS rebinding
			ips, err := f.resolveAndValidate(ctx, host)
			if err != nil {
				return nil, err
			}
			var lastErr error
			for _, ip := range ips {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			if lastErr == nil {
				lastErr = ErrBlockedHost
			}
			return nil, lastErr
		},
	}

	f.client = &http.Client{
		Timeout:   DefaultTimeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= MaxRedirects {
				return ErrTooManyRedirects
			}
			if _, err := ValidateURL(req.URL.String()); err != nil {
				return fmt.Errorf("redirect blocked: %w", err)
			}
			return nil
		},
	}
	return f
}

func (f *SafeFetcher) resolveAndValidate(ctx context.Context, host string) ([]net.IP, error) {
	if ip := net.ParseIP(host); ip != nil {
		if !f.skipIPCheck && IsBlockedIP(ip) {
			return nil, fmt.Errorf("%w: %s", ErrBlockedIP, ip.String())
		}
		return []net.IP{ip}, nil
	}
	addrs, err := f.resolver(ctx, host)
	if err != nil {
		return nil, fmt.Errorf("dns lookup failed: %w", err)
	}
	if len(addrs) == 0 {
		return nil, fmt.Errorf("%w: no DNS records for %s", ErrBlockedHost, host)
	}
	valid := make([]net.IP, 0, len(addrs))
	for _, a := range addrs {
		if !f.skipIPCheck && IsBlockedIP(a.IP) {
			return nil, fmt.Errorf("%w: %s resolved to %s", ErrBlockedIP, host, a.IP.String())
		}
		valid = append(valid, a.IP)
	}
	return valid, nil
}

func (f *SafeFetcher) acquireHost(ctx context.Context, host string) (func(), error) {
	key := strings.ToLower(strings.TrimSpace(host))
	f.hostSemsMu.Lock()
	sem, ok := f.hostSems[key]
	if !ok {
		sem = make(chan struct{}, MaxPerHostInflight)
		f.hostSems[key] = sem
	}
	f.hostSemsMu.Unlock()

	select {
	case sem <- struct{}{}:
		return func() { <-sem }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (f *SafeFetcher) Fetch(ctx context.Context, req FetchRequest) (*FetchResponse, error) {
	parsed, err := ValidateURL(req.URL)
	if err != nil {
		return nil, err
	}
	release, err := f.acquireHost(ctx, parsed.Hostname())
	if err != nil {
		return nil, err
	}
	defer release()

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("User-Agent", UserAgent)
	httpReq.Header.Set("Accept", "application/rss+xml, application/atom+xml, application/feed+json, application/json, application/xml, text/xml;q=0.9, */*;q=0.1")
	httpReq.Header.Set("Accept-Encoding", "gzip")
	if req.ETag != "" {
		httpReq.Header.Set("If-None-Match", req.ETag)
	}
	if req.LastModified != "" {
		httpReq.Header.Set("If-Modified-Since", req.LastModified)
	}

	resp, err := f.client.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	out := &FetchResponse{
		StatusCode:   resp.StatusCode,
		ETag:         strings.TrimSpace(resp.Header.Get("ETag")),
		LastModified: strings.TrimSpace(resp.Header.Get("Last-Modified")),
		ContentType:  strings.TrimSpace(resp.Header.Get("Content-Type")),
		RetryAfter:   ParseRetryAfter(resp.Header.Get("Retry-After")),
		FinalURL:     resp.Request.URL.String(),
	}

	if resp.StatusCode == http.StatusNotModified {
		return out, nil
	}

	// Enforce compressed wire budget
	limitedWire := io.LimitReader(resp.Body, MaxCompressedBytes+1)
	var reader io.Reader = limitedWire
	if strings.EqualFold(strings.TrimSpace(resp.Header.Get("Content-Encoding")), "gzip") {
		gz, err := gzip.NewReader(limitedWire)
		if err != nil {
			return nil, fmt.Errorf("invalid gzip response: %w", err)
		}
		defer gz.Close()
		reader = io.LimitReader(gz, MaxDecompressedSize+1)
	}

	body, err := io.ReadAll(reader)
	if err != nil {
		return nil, fmt.Errorf("read response body: %w", err)
	}
	if len(body) > MaxDecompressedSize || len(body) > MaxCompressedBytes && !strings.EqualFold(resp.Header.Get("Content-Encoding"), "gzip") {
		return nil, ErrResponseTooLarge
	}
	out.Body = body
	return out, nil
}

// ParseRetryAfter parses an HTTP Retry-After header (seconds or HTTP-date).
func ParseRetryAfter(val string) time.Duration {
	v := strings.TrimSpace(val)
	if v == "" {
		return 0
	}
	if secs, err := strconv.Atoi(v); err == nil && secs > 0 {
		if secs > 86400 {
			secs = 86400
		}
		return time.Duration(secs) * time.Second
	}
	if t, err := http.ParseTime(v); err == nil {
		d := time.Until(t)
		if d > 0 {
			if d > 24*time.Hour {
				d = 24 * time.Hour
			}
			return d
		}
	}
	return 0
}
