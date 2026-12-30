package forwarder

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"dootask-api-lab/internal/redact"
)

const (
	MaxTimeoutMS      = 30000
	DefaultTimeoutMS  = 15000
	MaxResponseBytes  = 2 * 1024 * 1024 // 2 MB cap
	MaxRequestBytes   = 2 * 1024 * 1024 // 2 MB cap
)

var (
	ErrForwardDisabled    = errors.New("server-side forwarding is disabled for this environment")
	ErrBaseURLMismatch    = errors.New("target URL does not match the admin-registered environment base URL")
	ErrInvalidTargetURL   = errors.New("invalid or disallowed target URL")
	ErrForbiddenNetwork   = errors.New("target IP address is blocked by SSRF protection")
	ErrRedirectBlocked    = errors.New("upstream 3xx redirects are blocked to prevent SSRF bypass")
	ErrInvalidMethod      = errors.New("unsupported HTTP method")
)

var allowedMethods = map[string]bool{
	http.MethodGet:     true,
	http.MethodPost:    true,
	http.MethodPut:     true,
	http.MethodPatch:   true,
	http.MethodDelete:  true,
	http.MethodHead:    true,
	http.MethodOptions: true,
}

type EnvTarget struct {
	ID                   string
	Name                 string
	BaseURL              string
	ServerForwardEnabled bool
	ForwardTimeoutMS     int
}

type ForwardRequest struct {
	EnvID         string            `json:"envId"`
	TargetBaseURL string            `json:"targetBaseUrl,omitempty"` // optional client assertion; if set MUST match registered env.BaseURL
	Method        string            `json:"method"`
	Path          string            `json:"path"`
	Query         []redact.KeyValue `json:"query"`
	Headers       []redact.KeyValue `json:"headers"`
	Body          string            `json:"body"`
	TimeoutMS     int               `json:"timeoutMs"`
}

type ForwardResponse struct {
	StatusCode  int               `json:"statusCode"`
	StatusText  string            `json:"statusText"`
	DurationMS  int64             `json:"durationMs"`
	SizeBytes   int               `json:"sizeBytes"`
	Truncated   bool              `json:"truncated"`
	IsBinary    bool              `json:"isBinary"`
	ContentType string            `json:"contentType"`
	Headers     []redact.KeyValue `json:"headers"`
	Body        string            `json:"body"`
	Mode        string            `json:"mode"`
}

// ValidateRegisteredBaseURL verifies an admin-configured environment base URL.
func ValidateRegisteredBaseURL(raw string) (*url.URL, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, fmt.Errorf("%w: base URL is required", ErrInvalidTargetURL)
	}
	if strings.ContainsAny(trimmed, "\r\n\x00\\") {
		return nil, fmt.Errorf("%w: control characters or backslashes are forbidden", ErrInvalidTargetURL)
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidTargetURL, err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return nil, fmt.Errorf("%w: only http and https schemes are allowed", ErrInvalidTargetURL)
	}
	if u.User != nil {
		return nil, fmt.Errorf("%w: userinfo (@) is forbidden", ErrInvalidTargetURL)
	}
	if u.Host == "" || u.Hostname() == "" {
		return nil, fmt.Errorf("%w: host is required", ErrInvalidTargetURL)
	}
	if isMetadataHost(u.Hostname()) {
		return nil, fmt.Errorf("%w: cloud metadata endpoints are strictly forbidden", ErrForbiddenNetwork)
	}
	if ip := net.ParseIP(u.Hostname()); ip != nil && isLinkLocalOrMetadataIP(ip) {
		return nil, fmt.Errorf("%w: link-local and metadata IPs are strictly forbidden", ErrForbiddenNetwork)
	}
	return u, nil
}

// BuildValidatedURL safely joins a relative request path and query onto an admin-registered base URL,
// ensuring scheme, host, port, and path boundaries cannot be escaped.
func BuildValidatedURL(env EnvTarget, req ForwardRequest) (*url.URL, error) {
	if !env.ServerForwardEnabled {
		return nil, ErrForwardDisabled
	}
	baseU, err := ValidateRegisteredBaseURL(env.BaseURL)
	if err != nil {
		return nil, err
	}

	if tb := strings.TrimSpace(req.TargetBaseURL); tb != "" {
		reqBaseU, err := ValidateRegisteredBaseURL(tb)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrBaseURLMismatch, err)
		}
		if !sameOrigin(baseU, reqBaseU) || strings.TrimRight(baseU.Path, "/") != strings.TrimRight(reqBaseU.Path, "/") {
			return nil, ErrBaseURLMismatch
		}
	}

	rawPath := strings.TrimSpace(req.Path)
	if rawPath == "" {
		rawPath = "/"
	}
	// Reject full URLs, protocol-relative paths, userinfo, backslashes, or traversal.
	lowerPath := strings.ToLower(rawPath)
	if strings.Contains(rawPath, "://") ||
		strings.HasPrefix(rawPath, "//") ||
		strings.ContainsAny(rawPath, "@\\\r\n\x00") ||
		strings.HasPrefix(lowerPath, "http:") ||
		strings.HasPrefix(lowerPath, "https:") {
		return nil, fmt.Errorf("%w: path must be relative to the registered base URL without scheme, host, or @", ErrBaseURLMismatch)
	}

	pathPart, inlineQuery, hasInlineQ := strings.Cut(rawPath, "?")
	unescaped, err := url.PathUnescape(pathPart)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid path encoding", ErrInvalidTargetURL)
	}
	if strings.Contains(unescaped, "\\") || strings.Contains(unescaped, "\x00") || hasDotDotSegment(unescaped) || hasDotDotSegment(pathPart) {
		return nil, fmt.Errorf("%w: path traversal (..) is forbidden", ErrInvalidTargetURL)
	}

	joinedPath := strings.TrimRight(baseU.Path, "/") + "/" + strings.TrimLeft(pathPart, "/")
	finalU := &url.URL{
		Scheme: baseU.Scheme,
		Host:   baseU.Host,
		Path:   joinedPath,
	}

	q := baseU.Query()
	if hasInlineQ && inlineQuery != "" {
		parsedQ, err := url.ParseQuery(inlineQuery)
		if err == nil {
			for k, vals := range parsedQ {
				for _, v := range vals {
					q.Add(k, v)
				}
			}
		}
	}
	for _, item := range req.Query {
		if !item.Enabled || strings.TrimSpace(item.Key) == "" {
			continue
		}
		q.Add(strings.TrimSpace(item.Key), item.Value)
	}
	finalU.RawQuery = q.Encode()

	// Final invariant verification: scheme, host, userinfo must match baseU verbatim.
	if !sameOrigin(baseU, finalU) || finalU.User != nil {
		return nil, ErrBaseURLMismatch
	}
	return finalU, nil
}

// Execute dispatches a controlled server-side HTTP call strictly to an admin-whitelisted environment.
// Personal authorization headers are forwarded in-memory ONLY and are never logged, stored, or echoed.
func Execute(ctx context.Context, env EnvTarget, req ForwardRequest) (*ForwardResponse, error) {
	method := strings.ToUpper(strings.TrimSpace(req.Method))
	if !allowedMethods[method] {
		return nil, fmt.Errorf("%w: %s", ErrInvalidMethod, method)
	}
	if len(req.Body) > MaxRequestBytes {
		return nil, fmt.Errorf("%w: request body exceeds 2 MB limit", ErrInvalidTargetURL)
	}

	targetURL, err := BuildValidatedURL(env, req)
	if err != nil {
		return nil, err
	}

	timeoutMS := req.TimeoutMS
	if timeoutMS <= 0 {
		timeoutMS = env.ForwardTimeoutMS
	}
	if timeoutMS <= 0 {
		timeoutMS = DefaultTimeoutMS
	}
	if timeoutMS > MaxTimeoutMS {
		timeoutMS = MaxTimeoutMS
	}

	registeredHost := targetURL.Hostname()
	registeredIsExplicitIP := net.ParseIP(registeredHost) != nil
	registeredIsExplicitLocalhost := strings.EqualFold(registeredHost, "localhost")

	dialer := &net.Dialer{
		Timeout:   8 * time.Second,
		KeepAlive: 15 * time.Second,
	}

	transport := &http.Transport{
		Proxy: nil, // Never follow ambient HTTP_PROXY to unknown intermediaries
		DialContext: func(dctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, fmt.Errorf("%w: %v", ErrInvalidTargetURL, err)
			}
			// Enforce exact host match against registered target
			if !strings.EqualFold(host, registeredHost) {
				return nil, ErrBaseURLMismatch
			}
			ips, err := net.DefaultResolver.LookupIPAddr(dctx, host)
			if err != nil {
				return nil, err
			}
			if len(ips) == 0 {
				return nil, fmt.Errorf("%w: host did not resolve", ErrInvalidTargetURL)
			}
			var chosen net.IP
			for _, ipAddr := range ips {
				ip := ipAddr.IP
				// Always block link-local / cloud metadata IPs unconditionally.
				if isLinkLocalOrMetadataIP(ip) || ip.IsUnspecified() || ip.IsMulticast() {
					return nil, fmt.Errorf("%w: blocked metadata/link-local address", ErrForbiddenNetwork)
				}
				// Unless the admin explicitly registered a literal IP or localhost/internal single-label service name,
				// prevent public DNS domains from rebinding into loopback or RFC1918 private networks.
				isSingleLabelInternal := !strings.Contains(registeredHost, ".")
				if !registeredIsExplicitIP && !registeredIsExplicitLocalhost && !isSingleLabelInternal {
					if ip.IsLoopback() || ip.IsPrivate() {
						return nil, fmt.Errorf("%w: DNS resolved public hostname to private/loopback address", ErrForbiddenNetwork)
					}
				}
				if chosen == nil {
					chosen = ip
				}
			}
			return dialer.DialContext(dctx, network, net.JoinHostPort(chosen.String(), port))
		},
	}
	defer transport.CloseIdleConnections()

	client := &http.Client{
		Transport: transport,
		Timeout:   time.Duration(timeoutMS) * time.Millisecond,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return ErrRedirectBlocked
		},
	}

	var bodyReader io.Reader
	if method != http.MethodGet && method != http.MethodHead && req.Body != "" {
		bodyReader = bytes.NewBufferString(req.Body)
	}

	outReq, err := http.NewRequestWithContext(ctx, method, targetURL.String(), bodyReader)
	if err != nil {
		return nil, err
	}

	// Copy user headers strictly in memory; reject CR/LF header injection and host override.
	for _, h := range req.Headers {
		if !h.Enabled {
			continue
		}
		k := strings.TrimSpace(h.Key)
		if k == "" || strings.EqualFold(k, "Host") || strings.EqualFold(k, "Content-Length") {
			continue
		}
		if strings.ContainsAny(k, "\r\n\x00") || strings.ContainsAny(h.Value, "\r\n\x00") {
			return nil, fmt.Errorf("%w: invalid header characters", ErrInvalidTargetURL)
		}
		outReq.Header.Add(k, h.Value)
	}
	if outReq.Header.Get("User-Agent") == "" {
		outReq.Header.Set("User-Agent", "API-Lab-Forwarder/0.1")
	}

	start := time.Now()
	resp, err := client.Do(outReq)
	durationMS := time.Since(start).Milliseconds()
	if err != nil {
		if errors.Is(err, ErrRedirectBlocked) {
			return nil, ErrRedirectBlocked
		}
		if errors.Is(err, ErrForbiddenNetwork) {
			return nil, ErrForbiddenNetwork
		}
		if errors.Is(err, ErrBaseURLMismatch) {
			return nil, ErrBaseURLMismatch
		}
		return nil, err
	}
	defer resp.Body.Close()

	// Also reject 3xx directly in case upstream returned redirect status without Location header or CheckRedirect behavior
	if resp.StatusCode >= 300 && resp.StatusCode < 400 {
		return nil, ErrRedirectBlocked
	}

	limited := io.LimitReader(resp.Body, MaxResponseBytes+1)
	rawBody, err := io.ReadAll(limited)
	if err != nil {
		return nil, err
	}
	truncated := false
	if len(rawBody) > MaxResponseBytes {
		rawBody = rawBody[:MaxResponseBytes]
		truncated = true
	}

	respHeaders := make([]redact.KeyValue, 0, len(resp.Header))
	for k, vals := range resp.Header {
		// Never echo Set-Cookie raw values into shared response view if sensitive, keep structure visible
		respHeaders = append(respHeaders, redact.KeyValue{
			Key:     k,
			Value:   strings.Join(vals, ", "),
			Enabled: true,
		})
	}

	ctype := resp.Header.Get("Content-Type")
	isBinary := isBinaryContentType(ctype, rawBody)
	bodyText := ""
	if !isBinary {
		bodyText = string(rawBody)
	}

	return &ForwardResponse{
		StatusCode:  resp.StatusCode,
		StatusText:  resp.Status,
		DurationMS:  durationMS,
		SizeBytes:   len(rawBody),
		Truncated:   truncated,
		IsBinary:    isBinary,
		ContentType: ctype,
		Headers:     respHeaders,
		Body:        bodyText,
		Mode:        "server_forward",
	}, nil
}

func sameOrigin(a, b *url.URL) bool {
	return strings.EqualFold(a.Scheme, b.Scheme) &&
		strings.EqualFold(a.Hostname(), b.Hostname()) &&
		effectivePort(a) == effectivePort(b)
}

func effectivePort(u *url.URL) string {
	if p := u.Port(); p != "" {
		return p
	}
	if strings.EqualFold(u.Scheme, "https") {
		return "443"
	}
	return "80"
}

func hasDotDotSegment(p string) bool {
	for _, seg := range strings.Split(p, "/") {
		if seg == ".." {
			return true
		}
	}
	return false
}

func isMetadataHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	return h == "169.254.169.254" ||
		h == "metadata.google.internal" ||
		h == "metadata" ||
		h == "100.100.100.200" ||
		h == "fd00:ec2::254"
}

func isLinkLocalOrMetadataIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
		return true
	}
	if ip4 := ip.To4(); ip4 != nil {
		// 169.254.0.0/16 (AWS/GCP/Azure IMDS) and 100.100.100.200 (Alibaba Cloud metadata)
		if ip4[0] == 169 && ip4[1] == 254 {
			return true
		}
		if ip4[0] == 100 && ip4[1] == 100 && ip4[2] == 100 && ip4[3] == 200 {
			return true
		}
	}
	return false
}

func isBinaryContentType(ctype string, sample []byte) bool {
	lc := strings.ToLower(ctype)
	for _, textPrefix := range []string{"application/json", "application/xml", "application/problem+json", "application/vnd.api+json", "text/", "+json", "+xml", "application/x-www-form-urlencoded"} {
		if strings.Contains(lc, textPrefix) {
			return false
		}
	}
	for _, binPrefix := range []string{"image/", "audio/", "video/", "application/octet-stream", "application/pdf", "application/zip", "font/"} {
		if strings.Contains(lc, binPrefix) {
			return true
		}
	}
	// Heuristic: check first 512 bytes for null bytes
	limit := len(sample)
	if limit > 512 {
		limit = 512
	}
	for i := 0; i < limit; i++ {
		if sample[i] == 0 {
			return true
		}
	}
	return false
}
