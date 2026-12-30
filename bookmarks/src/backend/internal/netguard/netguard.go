package netguard

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

var (
	ErrInvalidURL         = errors.New("invalid URL")
	ErrUnsupportedScheme  = errors.New("only http and https URLs are allowed")
	ErrBlockedHost        = errors.New("target host is blocked by SSRF policy")
	ErrBlockedIP          = errors.New("target IP address is private, loopback, link-local, or reserved")
	ErrTooManyRedirects   = errors.New("too many redirects")
	ErrNoResolvedAddress  = errors.New("unable to resolve target host")
)

const DefaultMaxRedirects = 5

// IPResolver abstracts DNS lookup so tests can inject deterministic records
// (including DNS rebinding simulations).
type IPResolver interface {
	LookupIPAddr(ctx context.Context, host string) ([]net.IPAddr, error)
}

var blockedPrefixes []netip.Prefix

func init() {
	cidrs := []string{
		// IPv4 unspecified, loopback, RFC1918 private, CGNAT, link-local (incl. AWS/GCP/Azure metadata 169.254.169.254)
		"0.0.0.0/8",
		"10.0.0.0/8",
		"100.64.0.0/10",     // CGNAT & Alibaba Cloud metadata (100.100.100.200)
		"127.0.0.0/8",       // Loopback
		"169.254.0.0/16",    // Link-local & Cloud Metadata
		"172.16.0.0/12",     // RFC1918
		"192.0.0.0/24",      // IETF Protocol Assignments
		"192.0.2.0/24",      // TEST-NET-1
		"192.88.99.0/24",    // 6to4 Relay Anycast
		"192.168.0.0/16",    // RFC1918
		"198.18.0.0/15",     // Benchmarking
		"198.51.100.0/24",   // TEST-NET-2
		"203.0.113.0/24",    // TEST-NET-3
		"224.0.0.0/4",       // Multicast
		"240.0.0.0/4",       // Reserved / Broadcast
		"255.255.255.255/32",
		// IPv6 unspecified, loopback, NAT64, ULA, link-local, multicast, documentation
		"::/128",
		"::1/128",
		"64:ff9b::/96",
		"64:ff9b:1::/48",
		"100::/64",
		"2001:db8::/32",
		"fc00::/7",   // ULA
		"fe80::/10",  // Link-local
		"fec0::/10",  // Deprecated site-local
		"ff00::/8",   // Multicast
	}
	for _, c := range cidrs {
		blockedPrefixes = append(blockedPrefixes, netip.MustParsePrefix(c))
	}
}

// ValidateIP checks whether an IP address is safe for outbound server-side fetching.
// It unmaps IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1) before checking.
func ValidateIP(addr netip.Addr) error {
	if !addr.IsValid() {
		return ErrBlockedIP
	}
	// Unmap ::ffff:a.b.c.d -> a.b.c.d so IPv4-mapped IPv6 cannot bypass IPv4 rules.
	unmapped := addr.Unmap()
	if unmapped.IsLoopback() ||
		unmapped.IsPrivate() ||
		unmapped.IsLinkLocalUnicast() ||
		unmapped.IsLinkLocalMulticast() ||
		unmapped.IsMulticast() ||
		unmapped.IsUnspecified() ||
		!unmapped.IsGlobalUnicast() {
		return fmt.Errorf("%w: %s", ErrBlockedIP, unmapped.String())
	}
	for _, p := range blockedPrefixes {
		if p.Contains(unmapped) {
			return fmt.Errorf("%w: %s", ErrBlockedIP, unmapped.String())
		}
	}
	return nil
}

// ValidateNetIP validates a standard library net.IP.
func ValidateNetIP(ip net.IP) error {
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return ErrBlockedIP
	}
	return ValidateIP(addr)
}

// ValidateURL parses and checks URL scheme, hostname, and literal IPs.
func ValidateURL(rawURL string) (*url.URL, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return nil, ErrInvalidURL
	}
	u, err := url.Parse(trimmed)
	if err != nil || u == nil {
		return nil, ErrInvalidURL
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return nil, ErrUnsupportedScheme
	}
	host := strings.TrimSpace(u.Hostname())
	if host == "" {
		return nil, ErrInvalidURL
	}
	lowerHost := strings.ToLower(strings.TrimSuffix(host, "."))
	if lowerHost == "localhost" ||
		strings.HasSuffix(lowerHost, ".localhost") ||
		strings.HasSuffix(lowerHost, ".local") ||
		strings.HasSuffix(lowerHost, ".internal") ||
		strings.HasSuffix(lowerHost, ".home.arpa") ||
		lowerHost == "metadata" ||
		lowerHost == "metadata.google.internal" ||
		lowerHost == "instance-data" {
		return nil, fmt.Errorf("%w: %s", ErrBlockedHost, host)
	}

	// If host is an IP literal (IPv4 or IPv6), validate immediately.
	if addr, err := netip.ParseAddr(lowerHost); err == nil {
		if err := ValidateIP(addr); err != nil {
			return nil, err
		}
	}
	return u, nil
}

// ResolveAndValidate resolves host via resolver and validates EVERY returned IP.
func ResolveAndValidate(ctx context.Context, resolver IPResolver, host string) ([]netip.Addr, error) {
	if resolver == nil {
		resolver = net.DefaultResolver
	}
	cleanHost := strings.TrimSpace(strings.TrimSuffix(host, "."))
	if cleanHost == "" {
		return nil, ErrInvalidURL
	}
	// Check literal IP first
	if addr, err := netip.ParseAddr(cleanHost); err == nil {
		if err := ValidateIP(addr); err != nil {
			return nil, err
		}
		return []netip.Addr{addr.Unmap()}, nil
	}

	ips, err := resolver.LookupIPAddr(ctx, cleanHost)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrNoResolvedAddress, err)
	}
	if len(ips) == 0 {
		return nil, ErrNoResolvedAddress
	}

	valid := make([]netip.Addr, 0, len(ips))
	for _, ipAddr := range ips {
		addr, ok := netip.AddrFromSlice(ipAddr.IP)
		if !ok {
			return nil, ErrBlockedIP
		}
		if err := ValidateIP(addr); err != nil {
			return nil, err
		}
		valid = append(valid, addr.Unmap())
	}
	return valid, nil
}

type ClientOptions struct {
	Timeout            time.Duration
	MaxRedirects       int
	DisableCompression bool
	Resolver           IPResolver
	// AllowUnsafeDialForTest is strictly for unit testing local httptest servers
	// when testing non-SSRF functionality (compression, charset, HTML parsing).
	// Production code MUST leave this false.
	Dialer *net.Dialer
}

// NewSafeHTTPClient builds an *http.Client hardened against SSRF and DNS Rebinding:
//   - Validates URL scheme, hostname, and every resolved IP on initial request and every redirect hop (max 5).
//   - Custom DialContext re-resolves DNS, validates EVERY IP, and dials the validated IP literal directly,
//     preventing TOCTOU DNS Rebinding between check and TCP connect.
func NewSafeHTTPClient(opts ClientOptions) *http.Client {
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = 12 * time.Second
	}
	maxRedirects := opts.MaxRedirects
	if maxRedirects <= 0 {
		maxRedirects = DefaultMaxRedirects
	}
	resolver := opts.Resolver
	if resolver == nil {
		resolver = net.DefaultResolver
	}
	dialer := opts.Dialer
	if dialer == nil {
		dialer = &net.Dialer{
			Timeout:   8 * time.Second,
			KeepAlive: 15 * time.Second,
		}
	}

	transport := &http.Transport{
		Proxy:                 nil, // Never allow environment HTTP_PROXY to bypass SSRF checks
		DisableCompression:    opts.DisableCompression,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          32,
		IdleConnTimeout:       30 * time.Second,
		TLSHandshakeTimeout:   8 * time.Second,
		ResponseHeaderTimeout: timeout,
		TLSClientConfig: &tls.Config{
			MinVersion: tls.VersionTLS12,
		},
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, fmt.Errorf("%w: %v", ErrInvalidURL, err)
			}
			// Re-check host policy at connect time
			if _, err := ValidateURL("http://" + net.JoinHostPort(host, port)); err != nil {
				return nil, err
			}
			validIPs, err := ResolveAndValidate(ctx, resolver, host)
			if err != nil {
				return nil, err
			}
			var lastErr error
			for _, ip := range validIPs {
				target := net.JoinHostPort(ip.String(), port)
				conn, dialErr := dialer.DialContext(ctx, network, target)
				if dialErr == nil {
					return conn, nil
				}
				lastErr = dialErr
			}
			if lastErr != nil {
				return nil, lastErr
			}
			return nil, ErrNoResolvedAddress
		},
	}

	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxRedirects {
				return fmt.Errorf("%w (max %d)", ErrTooManyRedirects, maxRedirects)
			}
			if _, err := ValidateURL(req.URL.String()); err != nil {
				return err
			}
			// Validate DNS resolution on every redirect hop before sending request
			if _, err := ResolveAndValidate(req.Context(), resolver, req.URL.Hostname()); err != nil {
				return err
			}
			// Drop sensitive headers on cross-origin redirect
			req.Header.Del("Authorization")
			req.Header.Del("Cookie")
			return nil
		},
	}
}
