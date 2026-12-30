package proxy

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func setupFullTestStack(t *testing.T) (*Server, *httptest.Server, *mockMemosBackend, func()) {
	t.Helper()

	memosBackend := newMockMemosBackend()
	memosMux := http.NewServeMux()
	// Delegate API routes to mockMemosBackend, add index.html, proxy echo, SSE, large upload, WS upgrade.
	memosMux.Handle("/api/v1/instance/profile", memosBackend.handler())
	memosMux.Handle("/api/v1/auth/signin", memosBackend.handler())
	memosMux.Handle("/api/v1/users", memosBackend.handler())
	memosMux.Handle("/api/v1/users/", memosBackend.handler())

	memosMux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" && strings.Contains(r.Header.Get("Accept"), "text/html") {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(`<!doctype html><html><head><title>Memos</title></head><body><div id="root"></div></body></html>`))
			return
		}
		if r.URL.Path == "/api/v1/echo" {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Add("Set-Cookie", "upstream_cookie=abc; Path=/")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"path":     r.URL.Path,
				"rawQuery": r.URL.RawQuery,
				"host":     r.Host,
				"xff":      r.Header.Get("X-Forwarded-For"),
				"xfp":      r.Header.Get("X-Forwarded-Proto"),
				"xfh":      r.Header.Get("X-Forwarded-Host"),
				"cookie":   r.Header.Get("Cookie"),
			})
			return
		}
		if r.URL.Path == "/api/v1/auth/refresh" || r.URL.Path == "/api/v1/auth/signout" {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Add("Set-Cookie", "memos_refresh=rotated; Path=/; HttpOnly")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"endpoint": r.URL.Path,
				"cookie":   r.Header.Get("Cookie"),
			})
			return
		}
		if r.URL.Path == "/api/v1/upload" {
			h := sha256.New()
			n, err := io.Copy(h, r.Body)
			if err != nil {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			w.Header().Set("X-Received-Bytes", fmt.Sprintf("%d", n))
			w.Header().Set("X-Received-SHA256", hex.EncodeToString(h.Sum(nil)))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("uploaded"))
			return
		}
		if r.URL.Path == "/api/v1/sse" {
			w.Header().Set("Content-Type", "text/event-stream")
			w.Header().Set("Cache-Control", "no-cache")
			flusher, ok := w.(http.Flusher)
			if !ok {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			_, _ = w.Write([]byte("data: event-1\n\n"))
			flusher.Flush()
			// Hold connection open briefly to verify first event arrives before close.
			select {
			case <-r.Context().Done():
			case <-time.After(400 * time.Millisecond):
				_, _ = w.Write([]byte("data: event-2\n\n"))
				flusher.Flush()
			}
			return
		}
		if r.URL.Path == "/ws/echo" {
			if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
				w.WriteHeader(http.StatusUpgradeRequired)
				return
			}
			hj, ok := w.(http.Hijacker)
			if !ok {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			conn, bufrw, err := hj.Hijack()
			if err != nil {
				return
			}
			defer conn.Close()
			_, _ = bufrw.WriteString("HTTP/1.1 101 Switching Protocols\r\n" +
				"Upgrade: websocket\r\n" +
				"Connection: Upgrade\r\n" +
				"Sec-WebSocket-Accept: dummy-accept\r\n\r\n")
			_ = bufrw.Flush()
			// Simple line-based bidirectional echo over the upgraded raw tunnel.
			for {
				line, err := bufrw.ReadString('\n')
				if err != nil {
					return
				}
				if _, err := bufrw.WriteString("echo:" + line); err != nil {
					return
				}
				if err := bufrw.Flush(); err != nil {
					return
				}
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"proxied":true,"path":"` + r.URL.Path + `"}`))
	})

	memosSrv := httptest.NewServer(memosMux)

	pngAvatar := []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}
	dtMux := http.NewServeMux()
	dtMux.HandleFunc("/api/users/info", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.Header.Get("Authorization") {
		case "Bearer token-alice":
			_, _ = w.Write([]byte(`{"ret":1,"data":{"userid":1,"email":"alice@dt.local","nickname":"Alice","userimg":"/avatars/alice.png","identity":["admin"]}}`))
		case "Bearer token-bob":
			_, _ = w.Write([]byte(`{"ret":1,"data":{"userid":2,"email":"bob@dt.local","nickname":"Bob","userimg":"","identity":[]}}`))
		default:
			_, _ = w.Write([]byte(`{"ret":0,"msg":"invalid"}`))
		}
	})
	dtMux.HandleFunc("/avatars/alice.png", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(pngAvatar)
	})
	dtSrv := httptest.NewServer(dtMux)

	cfg := Config{
		Port:           7070,
		MemosUpstream:  memosSrv.URL,
		DooTaskURL:     dtSrv.URL,
		AdminUserIDs:   []int{1},
		InternalSecret: "integration-secret-1234",
		SSOEntryPath:   "/dootask-sso",
		PublicBase:     "/apps/memos",
		UsernamePrefix: "dootask-",
		RefreshTTL:     86400,
		RequestTimeout: 5000,
	}

	s, err := NewServer(cfg, NewLogger("silent", nil))
	if err != nil {
		t.Fatalf("NewServer failed: %v", err)
	}
	if err := s.Users().SeedAdmins(t.Context()); err != nil {
		t.Fatalf("SeedAdmins failed: %v", err)
	}
	proxySrv := httptest.NewServer(s)

	cleanup := func() {
		proxySrv.Close()
		memosSrv.Close()
		dtSrv.Close()
	}
	return s, proxySrv, memosBackend, cleanup
}

func TestHealthzAndHandshakeEntry(t *testing.T) {
	_, proxySrv, _, cleanup := setupFullTestStack(t)
	defer cleanup()

	resp, err := http.Get(proxySrv.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || string(body) != "ok" {
		t.Fatalf("healthz mismatch: status=%d body=%q", resp.StatusCode, string(body))
	}

	// Plain HTML GET / serves handshake page.
	req, _ := http.NewRequest(http.MethodGet, proxySrv.URL+"/", nil)
	req.Header.Set("Accept", "text/html,application/xhtml+xml")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || resp.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("unexpected entry response headers: status=%d cc=%q", resp.StatusCode, resp.Header.Get("Cache-Control"))
	}
	html := string(body)
	if !strings.Contains(html, `fetch("dootask-sso"`) || !strings.Contains(html, `{dootask:2,kind:'hello'}`) {
		t.Fatalf("handshake HTML missing expected protocol markers: %s", html)
	}

	// Non-HTML GET / passes straight through to upstream proxy.
	req, _ = http.NewRequest(http.MethodGet, proxySrv.URL+"/", nil)
	req.Header.Set("Accept", "application/json")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if !strings.Contains(string(body), `"proxied":true`) {
		t.Fatalf("non-HTML root request should be proxied, got %s", string(body))
	}
}

func TestSSOTicketFlowAccountSwitchAndReplayProtection(t *testing.T) {
	s, proxySrv, backend, cleanup := setupFullTestStack(t)
	defer cleanup()

	// 1. Invalid token -> 401.
	req, _ := http.NewRequest(http.MethodPost, proxySrv.URL+"/dootask-sso", strings.NewReader(`{"theme":"dark"}`))
	req.Header.Set("Authorization", "Bearer bad-token")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for invalid token, got %d", resp.StatusCode)
	}

	// 2. Alice SSO with dark theme + zh language.
	req, _ = http.NewRequest(http.MethodPost, proxySrv.URL+"/dootask-sso", strings.NewReader(`{"theme":"dark","language":"zh"}`))
	req.Header.Set("Authorization", "Bearer token-alice")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	var ssoResp struct {
		Ticket string `json:"ticket"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&ssoResp)
	resp.Body.Close()
	if resp.StatusCode != 200 || ssoResp.Ticket == "" {
		t.Fatalf("expected 200 with ticket, got status=%d ticket=%q", resp.StatusCode, ssoResp.Ticket)
	}

	// Verify avatar was synced for Alice.
	if !strings.HasPrefix(backend.accounts["dootask-1"].AvatarURL, "data:image/png;base64,") {
		t.Fatalf("expected Alice avatar data URI synced, got %q", backend.accounts["dootask-1"].AvatarURL)
	}

	// 3. Redeem ticket at GET /?ticket=...
	req, _ = http.NewRequest(http.MethodGet, proxySrv.URL+"/?ticket="+ssoResp.Ticket, nil)
	req.Header.Set("Accept", "text/html")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	html := string(body)
	if !strings.Contains(html, "memos_access_token") ||
		!strings.Contains(html, `localStorage.setItem('memos-theme',"default-dark")`) ||
		!strings.Contains(html, `localStorage.setItem('memos-locale',"zh-Hans")`) ||
		!strings.Contains(html, `<div id="dootask-splash">`) {
		t.Fatalf("injected HTML missing expected tokens/splash: %s", html)
	}
	setCookie := resp.Header.Get("Set-Cookie")
	if !strings.Contains(setCookie, "memos_refresh=refresh-dootask-1") ||
		!strings.Contains(setCookie, "HttpOnly") ||
		!strings.Contains(setCookie, "SameSite=Lax") ||
		!strings.Contains(setCookie, "Max-Age=86400") {
		t.Fatalf("unexpected Set-Cookie header: %q", setCookie)
	}

	// 4. Ticket replay must fail (one-time use) and serve handshake page instead.
	req, _ = http.NewRequest(http.MethodGet, proxySrv.URL+"/?ticket="+ssoResp.Ticket, nil)
	req.Header.Set("Accept", "text/html")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if strings.Contains(string(body), "memos_access_token") || !strings.Contains(string(body), "dootask:2") {
		t.Fatalf("replayed ticket should return handshake HTML, got: %s", string(body))
	}

	// 5. Switch account to Bob (oversized/invalid JSON body should still work with default prefs).
	oversized := strings.Repeat("x", 5000)
	req, _ = http.NewRequest(http.MethodPost, proxySrv.URL+"/dootask-sso", strings.NewReader(oversized))
	req.Header.Set("Authorization", "Bearer token-bob")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	ssoResp.Ticket = ""
	_ = json.NewDecoder(resp.Body).Decode(&ssoResp)
	resp.Body.Close()
	if resp.StatusCode != 200 || ssoResp.Ticket == "" {
		t.Fatalf("Bob SSO failed: status=%d", resp.StatusCode)
	}
	req, _ = http.NewRequest(http.MethodGet, proxySrv.URL+"/?ticket="+ssoResp.Ticket, nil)
	req.Header.Set("Accept", "text/html")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if !strings.Contains(resp.Header.Get("Set-Cookie"), "memos_refresh=refresh-dootask-2") {
		t.Fatalf("account switch did not replace memos_refresh cookie: %q", resp.Header.Get("Set-Cookie"))
	}
	if strings.Contains(string(body), "localStorage.setItem('memos-theme'") {
		t.Fatalf("unknown/empty theme should not overwrite localStorage memos-theme")
	}

	// 6. Ticket expiration.
	now := time.Now()
	s.now = func() time.Time { return now }
	expiredTicket := s.issueTicket(&Bootstrap{SignedIn: &SignInResult{AccessToken: "exp"}})
	s.now = func() time.Time { return now.Add(TicketTTL + time.Second) }
	if got := s.redeemTicket(expiredTicket); got != nil {
		t.Fatal("expired ticket should not be redeemable")
	}
}

func TestBlockedAuthPathsAndAllowedSignoutRefresh(t *testing.T) {
	_, proxySrv, _, cleanup := setupFullTestStack(t)
	defer cleanup()

	blocked := []string{
		"/api/v1/auth/signin",
		"/api/v1/users",
		"/memos.api.v1.AuthService/SignIn",
		"/memos.api.v1.UserService/CreateUser",
	}
	for _, p := range blocked {
		resp, err := http.Post(proxySrv.URL+p, "application/json", strings.NewReader(`{}`))
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusForbidden || !strings.Contains(string(body), "Direct sign-in is disabled") {
			t.Fatalf("POST %s should be 403, got %d body=%s", p, resp.StatusCode, string(body))
		}
	}

	// GET /api/v1/users must NOT be blocked (only POST is blocked).
	resp, err := http.Get(proxySrv.URL + "/api/v1/users")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode == http.StatusForbidden {
		t.Fatal("GET /api/v1/users must not be blocked")
	}

	// POST /api/v1/auth/refresh and /api/v1/auth/signout must pass through with cookies.
	for _, p := range []string{"/api/v1/auth/refresh", "/api/v1/auth/signout"} {
		req, _ := http.NewRequest(http.MethodPost, proxySrv.URL+p, strings.NewReader(`{}`))
		req.Header.Set("Cookie", "memos_refresh=my-rt")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		var out map[string]any
		_ = json.NewDecoder(resp.Body).Decode(&out)
		resp.Body.Close()
		if resp.StatusCode != 200 || out["cookie"] != "memos_refresh=my-rt" {
			t.Fatalf("%s proxy mismatch: status=%d out=%+v", p, resp.StatusCode, out)
		}
		if !strings.Contains(resp.Header.Get("Set-Cookie"), "memos_refresh=rotated") {
			t.Fatalf("%s Set-Cookie not forwarded: %q", p, resp.Header.Get("Set-Cookie"))
		}
	}
}

func TestReverseProxyHeadersStreamingAndSSE(t *testing.T) {
	_, proxySrv, _, cleanup := setupFullTestStack(t)
	defer cleanup()

	// 1. Headers, query params, cookies, X-Forwarded-* preservation (matching nginx.conf).
	req, _ := http.NewRequest(http.MethodGet, proxySrv.URL+"/api/v1/echo?a=1&b=hello%20world", nil)
	req.Header.Set("Cookie", "memos_refresh=abc; theme=dark")
	req.Header.Set("X-Forwarded-For", "203.0.113.9")
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-Host", "work.dootask.example")
	req.Header.Set("Connection", "upgrade") // nginx.conf always sets Connection: upgrade
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	var echo map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&echo)
	resp.Body.Close()

	if echo["rawQuery"] != "a=1&b=hello%20world" {
		t.Fatalf("query not preserved: %v", echo["rawQuery"])
	}
	if echo["cookie"] != "memos_refresh=abc; theme=dark" {
		t.Fatalf("cookie not forwarded: %v", echo["cookie"])
	}
	if echo["xfp"] != "https" || echo["xfh"] != "work.dootask.example" {
		t.Fatalf("X-Forwarded-Proto/Host not preserved: %+v", echo)
	}
	if !strings.HasPrefix(fmt.Sprint(echo["xff"]), "203.0.113.9, ") {
		t.Fatalf("X-Forwarded-For chain not appended: %v", echo["xff"])
	}
	if !strings.Contains(resp.Header.Get("Set-Cookie"), "upstream_cookie=abc") {
		t.Fatalf("upstream Set-Cookie not forwarded: %q", resp.Header.Get("Set-Cookie"))
	}

	// 2. Large streaming upload (4 MiB).
	payload := make([]byte, 4<<20)
	_, _ = rand.Read(payload)
	wantHash := sha256.Sum256(payload)
	resp, err = http.Post(proxySrv.URL+"/api/v1/upload", "application/octet-stream", bytes.NewReader(payload))
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || resp.Header.Get("X-Received-SHA256") != hex.EncodeToString(wantHash[:]) {
		t.Fatalf("large upload checksum mismatch: status=%d got=%s want=%s",
			resp.StatusCode, resp.Header.Get("X-Received-SHA256"), hex.EncodeToString(wantHash[:]))
	}

	// 3. SSE immediate flush verification (event-1 must arrive well before the 400ms stream end).
	start := time.Now()
	resp, err = http.Get(proxySrv.URL + "/api/v1/sse")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	reader := bufio.NewReader(resp.Body)
	line, err := reader.ReadString('\n')
	if err != nil {
		t.Fatalf("SSE read failed: %v", err)
	}
	elapsed := time.Since(start)
	if line != "data: event-1\n" {
		t.Fatalf("unexpected SSE event: %q", line)
	}
	if elapsed >= 300*time.Millisecond {
		t.Fatalf("SSE event was buffered instead of streamed immediately (elapsed=%v)", elapsed)
	}
}

func TestWebSocketUpgradeTransparentProxy(t *testing.T) {
	_, proxySrv, _, cleanup := setupFullTestStack(t)
	defer cleanup()

	addr := strings.TrimPrefix(proxySrv.URL, "http://")
	conn, err := net.DialTimeout("tcp", addr, 3*time.Second)
	if err != nil {
		t.Fatalf("dial proxy failed: %v", err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))

	upgradeReq := "GET /ws/echo HTTP/1.1\r\n" +
		"Host: " + addr + "\r\n" +
		"Upgrade: websocket\r\n" +
		"Connection: Upgrade\r\n" +
		"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
		"Sec-WebSocket-Version: 13\r\n\r\n"
	if _, err := conn.Write([]byte(upgradeReq)); err != nil {
		t.Fatalf("write upgrade req failed: %v", err)
	}

	br := bufio.NewReader(conn)
	statusLine, err := br.ReadString('\n')
	if err != nil {
		t.Fatalf("read status line failed: %v", err)
	}
	if !strings.Contains(statusLine, "101 Switching Protocols") {
		t.Fatalf("expected 101 Switching Protocols, got %q", statusLine)
	}
	// Drain response headers.
	for {
		h, err := br.ReadString('\n')
		if err != nil {
			t.Fatalf("read header failed: %v", err)
		}
		if h == "\r\n" {
			break
		}
	}

	// Bidirectional messages over the hijacked tunnel.
	for _, msg := range []string{"hello-ws\n", "second-frame\n"} {
		if _, err := conn.Write([]byte(msg)); err != nil {
			t.Fatalf("write tunnel message failed: %v", err)
		}
		reply, err := br.ReadString('\n')
		if err != nil {
			t.Fatalf("read tunnel reply failed: %v", err)
		}
		if reply != "echo:"+msg {
			t.Fatalf("unexpected tunnel echo: got %q, want %q", reply, "echo:"+msg)
		}
	}
}

func TestUpstreamErrorDegradationAndConcurrency(t *testing.T) {
	// Upstream down -> 502 Bad gateway.
	deadUpstream := httptest.NewServer(http.NotFoundHandler())
	deadUpstream.Close()

	cfg := Config{
		MemosUpstream:  deadUpstream.URL,
		DooTaskURL:     deadUpstream.URL,
		InternalSecret: "secret-12345678",
		SSOEntryPath:   "/dootask-sso",
		UsernamePrefix: "dootask-",
		RefreshTTL:     3600,
		RequestTimeout: 1000,
	}
	s, err := NewServer(cfg, NewLogger("silent", nil))
	if err != nil {
		t.Fatal(err)
	}
	ps := httptest.NewServer(s)
	defer ps.Close()

	resp, err := http.Get(ps.URL + "/api/v1/memos")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadGateway || string(body) != "Bad gateway" {
		t.Fatalf("expected 502 Bad gateway, got %d %q", resp.StatusCode, string(body))
	}

	// Concurrent SSO + ticket redemption under -race.
	_, liveProxy, _, cleanup := setupFullTestStack(t)
	defer cleanup()

	var wg sync.WaitGroup
	for range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req, _ := http.NewRequest(http.MethodPost, liveProxy.URL+"/dootask-sso", strings.NewReader(`{"theme":"light","language":"en"}`))
			req.Header.Set("Authorization", "Bearer token-bob")
			r, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Errorf("concurrent sso failed: %v", err)
				return
			}
			var out struct{ Ticket string }
			_ = json.NewDecoder(r.Body).Decode(&out)
			r.Body.Close()
			if r.StatusCode != 200 || out.Ticket == "" {
				t.Errorf("concurrent sso status=%d ticket=%q", r.StatusCode, out.Ticket)
				return
			}
			er, _ := http.NewRequest(http.MethodGet, liveProxy.URL+"/?ticket="+out.Ticket, nil)
			er.Header.Set("Accept", "text/html")
			resp2, err := http.DefaultClient.Do(er)
			if err != nil {
				t.Errorf("concurrent redeem failed: %v", err)
				return
			}
			b2, _ := io.ReadAll(resp2.Body)
			resp2.Body.Close()
			if resp2.StatusCode != 200 || !strings.Contains(string(b2), "memos_access_token") {
				t.Errorf("concurrent redeem missing token: status=%d", resp2.StatusCode)
			}
		}()
	}
	wg.Wait()
}

func TestInjectIndexHTMLAndFallbackOnIndexFetchFailure(t *testing.T) {
	raw := `<!doctype html><html><HEAD data-x="1"><title>M</title></HEAD><BODY><div id="root"></div></BODY></html>`
	out := InjectIndexHTML(raw, `tok"with</script>`, "2026-12-31T00:00:00Z", Prefs{Theme: "default-dark", Locale: "zh-Hans"})

	// json.Marshal escapes '<' as \u003c so </script> cannot break out of inline script.
	if strings.Contains(out, `tok"with</script>`) {
		t.Fatalf("unescaped </script> in injected token: %s", out)
	}
	if !strings.Contains(out, `<HEAD data-x="1"><script>`) {
		t.Fatalf("case-insensitive <HEAD> injection failed: %s", out)
	}
	if !strings.Contains(out, `<div id="dootask-splash"><div class="s"></div></div></body>`) {
		t.Fatalf("case-insensitive </BODY> splash injection failed: %s", out)
	}

	// Verify fallback to HandshakeHTML when FetchIndexHTML returns 500, while still forwarding Set-Cookie.
	memosSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/auth/signin":
			w.Header().Set("Grpc-Metadata-Set-Cookie", "memos_refresh=rt-fallback; Path=/; HttpOnly")
			_, _ = w.Write([]byte(`{"user":{"name":"users/dootask-2","username":"dootask-2","role":"USER","displayName":"Bob","email":"bob@dt.local"},"accessToken":"at-bob","accessTokenExpiresAt":"2026-12-31T00:00:00Z"}`))
		case "/":
			w.WriteHeader(http.StatusServiceUnavailable)
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer memosSrv.Close()

	dtSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"ret":1,"data":{"userid":2,"email":"bob@dt.local","nickname":"Bob"}}`))
	}))
	defer dtSrv.Close()

	s, err := NewServer(Config{
		MemosUpstream:  memosSrv.URL,
		DooTaskURL:     dtSrv.URL,
		InternalSecret: "secret-12345678",
		SSOEntryPath:   "/dootask-sso",
		UsernamePrefix: "dootask-",
		RefreshTTL:     3600,
		RequestTimeout: 5000,
	}, NewLogger("silent", nil))
	if err != nil {
		t.Fatal(err)
	}
	ps := httptest.NewServer(s)
	defer ps.Close()

	req, _ := http.NewRequest(http.MethodPost, ps.URL+"/dootask-sso", strings.NewReader(`{}`))
	req.Header.Set("Authorization", "Bearer ok")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	var sso struct{ Ticket string }
	_ = json.NewDecoder(resp.Body).Decode(&sso)
	resp.Body.Close()

	req, _ = http.NewRequest(http.MethodGet, ps.URL+"/?ticket="+sso.Ticket, nil)
	req.Header.Set("Accept", "text/html")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if !strings.Contains(string(body), "dootask:2") {
		t.Fatalf("expected handshake fallback when index.html fails, got %s", string(body))
	}
	if !strings.Contains(resp.Header.Get("Set-Cookie"), "memos_refresh=rt-fallback") {
		t.Fatalf("expected refresh cookie preserved on fallback, got %q", resp.Header.Get("Set-Cookie"))
	}
}

func TestReverseProxyBasePathAndLargeDownload(t *testing.T) {
	payload := make([]byte, 4<<20)
	_, _ = rand.Read(payload)
	wantHash := sha256.Sum256(payload)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/sub/file/big.bin" {
			w.Header().Set("Content-Type", "application/octet-stream")
			_, _ = w.Write(payload)
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer upstream.Close()

	s, err := NewServer(Config{
		MemosUpstream:  upstream.URL + "/sub",
		DooTaskURL:     upstream.URL,
		InternalSecret: "secret-12345678",
		SSOEntryPath:   "/dootask-sso",
		UsernamePrefix: "dootask-",
		RefreshTTL:     3600,
		RequestTimeout: 5000,
	}, NewLogger("debug", io.Discard))
	if err != nil {
		t.Fatal(err)
	}
	ps := httptest.NewServer(s)
	defer ps.Close()

	resp, err := http.Get(ps.URL + "/file/big.bin")
	if err != nil {
		t.Fatal(err)
	}
	h := sha256.New()
	n, err := io.Copy(h, resp.Body)
	resp.Body.Close()
	if err != nil || resp.StatusCode != 200 || n != int64(len(payload)) || hex.EncodeToString(h.Sum(nil)) != hex.EncodeToString(wantHash[:]) {
		t.Fatalf("large download mismatch: status=%d bytes=%d err=%v", resp.StatusCode, n, err)
	}
}

