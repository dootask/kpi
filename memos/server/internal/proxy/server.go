package proxy

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	// TicketTTL is how long a one-time SSO ticket stays redeemable.
	TicketTTL = 60 * time.Second
	// maxSSOJSONBody matches Node's 4096-byte JSON body cap on the SSO endpoint.
	maxSSOJSONBody = 4096
)

// Auth-bypass endpoints blocked so every login goes through DooTask SSO.
var blockedPaths = map[string]struct{}{
	"/api/v1/auth/signin":                 {},
	"/api/v1/users":                       {},
	"/memos.api.v1.AuthService/SignIn":    {},
	"/memos.api.v1.UserService/CreateUser": {},
}

var (
	headTagRe      = regexp.MustCompile(`(?i)<head[^>]*>`)
	closeBodyTagRe = regexp.MustCompile(`(?i)</body>`)
)

// Prefs holds theme and locale preferences to inject into the browser bootstrap.
type Prefs struct {
	Theme  string
	Locale string
}

// Bootstrap holds the authenticated session data produced by a successful SSO exchange.
type Bootstrap struct {
	SignedIn *SignInResult
	Prefs    Prefs
	Cookies  []string
	MemoID   string
}

type ticketEntry struct {
	boot    *Bootstrap
	expires time.Time
}

func jsString(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

const bgResolverJS = `var __t=THEME_EXPR||(function(){try{return localStorage.getItem('memos-theme')}catch(e){return null}})();` +
	`var __bg=({"default":"#faf9f5","default-dark":"#1d1f23","paper":"#f5ede4"})[__t]||"#faf9f5";`

// InjectIndexHTML injects the localStorage token/preferences bootstrap and flash-free
// loading splash into Memos' index.html.
func InjectIndexHTML(html, token, expiresAt string, prefs Prefs) string {
	return InjectIndexHTMLWithMemo(html, token, expiresAt, prefs, "")
}

// InjectIndexHTMLWithMemo injects the localStorage token/preferences bootstrap, flash-free
// loading splash, and optional deep-link target (/memos/<memoID>) into Memos' index.html.
func InjectIndexHTMLWithMemo(html, token, expiresAt string, prefs Prefs, memoIDRaw string) string {
	themeExpr := "null"
	if prefs.Theme != "" {
		themeExpr = jsString(prefs.Theme)
	}
	memoID := sanitizeMemoID(memoIDRaw)
	var head strings.Builder
	head.WriteString(`<script>(function(){try{`)
	head.WriteString(`localStorage.setItem('memos_access_token',` + jsString(token) + `);`)
	head.WriteString(`localStorage.setItem('memos_token_expires_at',` + jsString(expiresAt) + `);`)
	if prefs.Theme != "" {
		head.WriteString(`localStorage.setItem('memos-theme',` + jsString(prefs.Theme) + `);`)
	}
	if prefs.Locale != "" {
		head.WriteString(`localStorage.setItem('memos-locale',` + jsString(prefs.Locale) + `);`)
	}
	head.WriteString(strings.Replace(bgResolverJS, "THEME_EXPR", themeExpr, 1))
	head.WriteString(`document.documentElement.style.background=__bg;`)
	head.WriteString(`document.documentElement.style.setProperty('--dtbg',__bg);`)
	if memoID != "" {
		head.WriteString(`if(history.replaceState){var __b=location.pathname.replace(/\/+$/,'');history.replaceState({},'',__b+'/memos/'+` + jsString(memoID) + `);}`)
	} else {
		head.WriteString(`if(history.replaceState)history.replaceState({},'',location.pathname);`)
	}
	head.WriteString(`}catch(e){}})();</script>`)
	head.WriteString(`<style>#dootask-splash{position:fixed;inset:0;z-index:2147483647;background:var(--dtbg,#faf9f5);`)
	head.WriteString(`display:flex;align-items:center;justify-content:center;transition:opacity .25s}`)
	head.WriteString(`#dootask-splash .s{width:28px;height:28px;border:3px solid rgba(127,127,127,.25);`)
	head.WriteString(`border-top-color:rgba(127,127,127,.85);border-radius:50%;animation:dtspin .8s linear infinite}`)
	head.WriteString(`@keyframes dtspin{to{transform:rotate(360deg)}}</style>`)
	head.WriteString(`<script>(function(){function rm(){var s=document.getElementById('dootask-splash');`)
	head.WriteString(`if(s){s.style.opacity='0';setTimeout(function(){s.parentNode&&s.parentNode.removeChild(s);},250);}}`)
	head.WriteString(`function chk(){var r=document.getElementById('root');if(r&&r.childElementCount>0){rm();return true;}return false;}`)
	head.WriteString(`function start(){if(chk())return;var r=document.getElementById('root');`)
	head.WriteString(`if(r){var o=new MutationObserver(function(){if(chk())o.disconnect();});o.observe(r,{childList:true,subtree:true});}`)
	head.WriteString(`setTimeout(rm,8000);}`)
	head.WriteString(`if(document.readyState!=='loading')start();else document.addEventListener('DOMContentLoaded',start);})();</script>`)

	body := `<div id="dootask-splash"><div class="s"></div></div>`

	out := html
	if loc := headTagRe.FindStringIndex(out); loc != nil {
		out = out[:loc[1]] + head.String() + out[loc[1]:]
	}
	if loc := closeBodyTagRe.FindStringIndex(out); loc != nil {
		out = out[:loc[0]] + body + "</body>" + out[loc[1]:]
	}
	return out
}

// HandshakeHTML returns the DooTask iframe v2 handshake page served on plain entry loads.
func HandshakeHTML(ssoPath string) string {
	return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Memos</title>
<script>try{var t=localStorage.getItem('memos-theme');document.documentElement.style.background=({"default":"#faf9f5","default-dark":"#1d1f23","paper":"#f5ede4"})[t]||"#faf9f5";}catch(e){}</script>
<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui;color:#888}
.s{width:28px;height:28px;border:3px solid rgba(127,127,127,.25);border-top-color:rgba(127,127,127,.85);border-radius:50%;animation:dtspin .8s linear infinite}
@keyframes dtspin{to{transform:rotate(360deg)}}</style>
</head><body>
<div id="m"><div class="s"></div></div>
<script>
(function(){
  var zh=/^zh/i.test(navigator.language||'');
  var box=document.getElementById('m');
  function fail(){box.innerHTML='';box.textContent=zh?'无法登录 Memos，请从工作台重新打开。':'Unable to sign in. Please reopen Memos from your workspace.';}
  if(window.self===window.top||/[?&]ticket=/.test(location.search)){fail();return;}
  var done=false;
  var timer=setTimeout(function(){if(!done){done=true;fail();}},10000);
  window.addEventListener('message',function(e){
    var d=e.data;
    if(done||e.source!==window.parent||!d||d.dootask!==2||d.kind!=='welcome'||!d.token)return;
    done=true;clearTimeout(timer);
    var s=d.state||{};
    var memoId='';
    try{memoId=new URLSearchParams(location.search).get('memo_id')||'';}catch(err){}
    fetch(` + jsString(ssoPath) + `,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+d.token},body:JSON.stringify({theme:s.theme,language:s.language,memo_id:memoId})})
      .then(function(r){return r.ok?r.json():null;})
      .then(function(r){if(r&&r.ticket)location.replace(location.pathname+'?ticket='+encodeURIComponent(r.ticket));else fail();})
      .catch(fail);
  });
  window.parent.postMessage({dootask:2,kind:'hello'},'*');
})();
</script>
</body></html>`
}

// Server is the Memos SSO authentication proxy HTTP handler and lifecycle owner.
type Server struct {
	cfg     Config
	logger  *slog.Logger
	memos   *MemosClient
	dootask *DooTaskClient
	users   *UserManager
	proxy   *httputil.ReverseProxy

	mu      sync.Mutex
	tickets map[string]ticketEntry
	now     func() time.Time
}

// NewServer constructs a configured Memos auth proxy Server.
func NewServer(cfg Config, logger *slog.Logger) (*Server, error) {
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	targetURL, err := url.Parse(cfg.MemosUpstream)
	if err != nil {
		return nil, fmt.Errorf("invalid MEMOS_UPSTREAM %q: %w", cfg.MemosUpstream, err)
	}
	if targetURL.Scheme == "" || targetURL.Host == "" {
		return nil, fmt.Errorf("invalid MEMOS_UPSTREAM %q: missing scheme or host", cfg.MemosUpstream)
	}

	memos := NewMemosClient(cfg.MemosUpstream, cfg.RequestTimeout, logger)
	dootask := NewDooTaskClient(cfg.DooTaskURL, cfg.RequestTimeout, logger)
	users := NewUserManager(memos, cfg, logger)

	transport := &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: (&net.Dialer{
			Timeout:   30 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:     false, // Keep HTTP/1.1 to upstream so WebSocket Upgrade (101) works seamlessly
		MaxIdleConns:          100,
		MaxIdleConnsPerHost:   100,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		ResponseHeaderTimeout: 0,    // Matches proxyTimeout: 0 (SSE / long-poll safe)
		DisableCompression:    true, // Pass through Accept-Encoding / Content-Encoding transparently
	}

	rp := &httputil.ReverseProxy{
		Transport:     transport,
		FlushInterval: -1, // Immediate flush for SSE (/api/v1/sse) and streaming responses
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(targetURL)
			// Preserve incoming X-Forwarded-For chain from DooTask nginx before appending peer IP.
			if prior := pr.In.Header["X-Forwarded-For"]; len(prior) > 0 {
				pr.Out.Header["X-Forwarded-For"] = append([]string(nil), prior...)
			}
			pr.SetXForwarded()
			// Preserve X-Forwarded-Host and X-Forwarded-Proto when already provided by upstream nginx.
			if xfh := pr.In.Header.Get("X-Forwarded-Host"); xfh != "" {
				pr.Out.Header.Set("X-Forwarded-Host", xfh)
			}
			if xfp := pr.In.Header.Get("X-Forwarded-Proto"); xfp != "" {
				pr.Out.Header.Set("X-Forwarded-Proto", xfp)
			}
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
			logger.Error("proxy error", "err", err.Error())
			w.Header().Set("Content-Type", "text/plain")
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte("Bad gateway"))
		},
	}

	return &Server{
		cfg:     cfg,
		logger:  logger,
		memos:   memos,
		dootask: dootask,
		users:   users,
		proxy:   rp,
		tickets: make(map[string]ticketEntry),
		now:     time.Now,
	}, nil
}

// Users returns the Server's UserManager (used for startup admin seeding).
func (s *Server) Users() *UserManager {
	return s.users
}

// ServeHTTP routes health checks, SPA entry, SSO ticket exchange, auth-bypass blocks,
// and transparent HTTP/SSE/WebSocket reverse proxying.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	method := strings.ToUpper(r.Method)

	if path == "/healthz" {
		writeText(w, http.StatusOK, "ok")
		return
	}

	if method == http.MethodGet && (path == "/api/unified-search" || (s.cfg.PublicBase != "" && path == s.cfg.PublicBase+"/api/unified-search")) {
		s.handleUnifiedSearch(w, r)
		return
	}

	// SPA document load (root) — handshake with DooTask, then inject the Memos token.
	if method == http.MethodGet && (path == "/" || path == "") && strings.Contains(r.Header.Get("Accept"), "text/html") {
		s.handleEntry(w, r)
		return
	}

	if method == http.MethodPost && path == s.cfg.SSOEntryPath {
		s.handleSSO(w, r)
		return
	}

	// Force SSO: block direct sign-in / self-registration (REST + connect-RPC).
	// Token renewal uses Memos' own memos_refresh cookie; a reload re-runs SSO.
	if method == http.MethodPost {
		if _, blocked := blockedPaths[path]; blocked {
			writeJSON(w, http.StatusForbidden, map[string]string{
				"message": "Direct sign-in is disabled. Open Memos from your workspace.",
			})
			return
		}
	}

	s.proxy.ServeHTTP(w, r)
}

func (s *Server) issueTicket(boot *Bootstrap) string {
	now := s.now()
	var buf [24]byte
	_, _ = rand.Read(buf[:])
	id := base64.RawURLEncoding.EncodeToString(buf[:])

	s.mu.Lock()
	for k, v := range s.tickets {
		if !v.expires.After(now) {
			delete(s.tickets, k)
		}
	}
	s.tickets[id] = ticketEntry{
		boot:    boot,
		expires: now.Add(TicketTTL),
	}
	s.mu.Unlock()
	return id
}

func (s *Server) redeemTicket(id string) *Bootstrap {
	if id == "" {
		return nil
	}
	s.mu.Lock()
	entry, ok := s.tickets[id]
	if ok {
		delete(s.tickets, id)
	}
	s.mu.Unlock()
	if !ok || !entry.expires.After(s.now()) {
		return nil
	}
	return entry.boot
}

func (s *Server) bootstrapFromToken(ctx context.Context, token, themeRaw, langRaw string) (*Bootstrap, error) {
	dtUser := s.dootask.ResolveUser(ctx, token)
	if dtUser == nil {
		return nil, nil
	}

	signedIn, err := s.users.EnsureSignedIn(ctx, *dtUser)
	if err != nil {
		return nil, err
	}
	username := s.users.UsernameFor(dtUser.UserID)
	mapped := s.users.MapPreferences(themeRaw, langRaw)

	if err := s.users.ApplyPreferences(ctx, username, signedIn.AccessToken, themeRaw, langRaw); err != nil {
		s.logger.Warn("applyPreferences failed", "err", err.Error())
	}

	if dtUser.Avatar != "" && signedIn.User.AvatarURL == "" {
		dataURI := s.dootask.FetchAvatarDataUri(ctx, dtUser.Avatar)
		if dataURI != "" {
			if err := s.users.SetAvatar(ctx, username, dataURI); err != nil {
				s.logger.Warn("avatar sync failed", "err", err.Error())
			}
		}
	}

	var cookies []string
	if signedIn.RefreshToken != "" {
		cookies = []string{
			fmt.Sprintf("memos_refresh=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d", signedIn.RefreshToken, s.cfg.RefreshTTL),
		}
	}
	return &Bootstrap{
		SignedIn: signedIn,
		Prefs: Prefs{
			Theme:  mapped.Theme,
			Locale: mapped.Locale,
		},
		Cookies: cookies,
	}, nil
}

func (s *Server) handleSSO(w http.ResponseWriter, r *http.Request) {
	body := readSmallJSON(r.Body)
	theme, _ := body["theme"].(string)
	lang, _ := body["language"].(string)
	memoID, _ := body["memo_id"].(string)

	boot, err := s.bootstrapFromToken(r.Context(), readBearer(r), theme, lang)
	if err != nil {
		s.logger.Error("sso failed", "err", err.Error())
		writeJSON(w, http.StatusInternalServerError, map[string]string{"message": "SSO error"})
		return
	}
	if boot == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"message": "Invalid workspace app token."})
		return
	}
	boot.MemoID = sanitizeMemoID(memoID)
	writeJSON(w, http.StatusOK, map[string]string{"ticket": s.issueTicket(boot)})
}

func (s *Server) handleEntry(w http.ResponseWriter, r *http.Request) {
	boot := s.redeemTicket(r.URL.Query().Get("ticket"))
	var html string
	if boot != nil {
		html = s.memos.FetchIndexHTML(r.Context())
	}
	if boot == nil || html == "" {
		var cookies []string
		if boot != nil {
			cookies = boot.Cookies
		}
		writeHTML(w, HandshakeHTML(strings.TrimLeft(s.cfg.SSOEntryPath, "/")), cookies)
		return
	}
	memoID := sanitizeMemoID(boot.MemoID)
	if memoID == "" {
		memoID = sanitizeMemoID(r.URL.Query().Get("memo_id"))
	}
	injected := InjectIndexHTMLWithMemo(html, boot.SignedIn.AccessToken, boot.SignedIn.ExpiresAt, boot.Prefs, memoID)
	writeHTML(w, injected, boot.Cookies)
}

func readBearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if strings.HasPrefix(h, "Bearer ") {
		return strings.TrimSpace(h[len("Bearer "):])
	}
	return ""
}

// readSmallJSON reads up to maxSSOJSONBody bytes and parses a JSON object.
// Oversized or unparsable payloads return an empty map (matching Node behavior).
func readSmallJSON(r io.Reader) map[string]any {
	if r == nil {
		return map[string]any{}
	}
	data, err := io.ReadAll(io.LimitReader(r, maxSSOJSONBody+1))
	if err != nil || len(data) == 0 || len(data) > maxSSOJSONBody {
		return map[string]any{}
	}
	var out map[string]any
	if err := json.Unmarshal(data, &out); err != nil || out == nil {
		return map[string]any{}
	}
	return out
}

func writeText(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "text/plain")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

func writeJSON(w http.ResponseWriter, status int, obj any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(obj)
}

func writeHTML(w http.ResponseWriter, body string, cookies []string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	for _, c := range cookies {
		w.Header().Add("Set-Cookie", c)
	}
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, body)
}
