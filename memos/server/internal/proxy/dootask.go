package proxy

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	userAgent      = "DooTask-Memos-Proxy/0.1.0"
	maxAvatarBytes = 16 << 20 // 16 MiB safety cap
)

// DooTaskUser represents an identity resolved from DooTask's /api/users/info.
type DooTaskUser struct {
	UserID        int
	Email         string
	Nickname      string
	Avatar        string
	IsSystemAdmin bool
}

// DooTaskClient talks to the DooTask main API to verify app tokens and fetch avatars.
type DooTaskClient struct {
	baseURL string
	http    *http.Client
	logger  *slog.Logger
}

// NewDooTaskClient creates a DooTaskClient with the given base URL and timeout in milliseconds.
func NewDooTaskClient(baseURL string, timeoutMs int, logger *slog.Logger) *DooTaskClient {
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	return &DooTaskClient{
		baseURL: strings.TrimRight(baseURL, "/"),
		http: &http.Client{
			Timeout: time.Duration(timeoutMs) * time.Millisecond,
		},
		logger: logger,
	}
}

type dootaskInfoEnvelope struct {
	Ret  int             `json:"ret"`
	Msg  string          `json:"msg"`
	Data json.RawMessage `json:"data"`
}

type dootaskUserData struct {
	UserID           json.RawMessage `json:"userid"`
	Email            any             `json:"email"`
	Nickname         any             `json:"nickname"`
	NicknameOriginal any             `json:"nickname_original"`
	UserImg          any             `json:"userimg"`
	Identity         []any           `json:"identity"`
}

// ResolveUser validates a DooTask app token and returns the resolved user, or nil.
func (c *DooTaskClient) ResolveUser(ctx context.Context, token string) *DooTaskUser {
	if token == "" {
		return nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/api/users/info", nil)
	if err != nil {
		c.logger.Error("token validation request failed", "err", err.Error())
		return nil
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("User-Agent", userAgent)

	resp, err := c.http.Do(req)
	if err != nil {
		c.logger.Error("token validation request failed", "err", err.Error())
		return nil
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, resp.Body)
		c.logger.Error("token validation request failed", "status", resp.StatusCode)
		return nil
	}

	var env dootaskInfoEnvelope
	if err := json.NewDecoder(resp.Body).Decode(&env); err != nil {
		c.logger.Error("token validation request failed", "err", err.Error())
		return nil
	}
	if env.Ret != 1 || len(env.Data) == 0 || string(env.Data) == "null" {
		c.logger.Warn("token validation rejected", "ret", env.Ret, "msg", env.Msg)
		return nil
	}

	var data dootaskUserData
	if err := json.Unmarshal(env.Data, &data); err != nil {
		c.logger.Warn("token validation rejected", "ret", env.Ret, "msg", env.Msg)
		return nil
	}

	userid, ok := parsePositiveUserID(data.UserID)
	if !ok {
		return nil
	}

	email, _ := data.Email.(string)
	nickname, _ := data.Nickname.(string)
	if nickname == "" {
		nickname, _ = data.NicknameOriginal.(string)
	}
	if nickname == "" {
		nickname = fmt.Sprintf("User %d", userid)
	}

	isAdmin := false
	for _, item := range data.Identity {
		if s, ok := item.(string); ok && s == "admin" {
			isAdmin = true
			break
		}
	}

	return &DooTaskUser{
		UserID:        userid,
		Email:         email,
		Nickname:      nickname,
		Avatar:        normalizeAvatar(data.UserImg),
		IsSystemAdmin: isAdmin,
	}
}

func parsePositiveUserID(raw json.RawMessage) (int, bool) {
	if len(raw) == 0 {
		return 0, false
	}
	var n int
	if err := json.Unmarshal(raw, &n); err == nil {
		return n, n > 0
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		parsed, err := strconv.Atoi(strings.TrimSpace(s))
		if err == nil && parsed > 0 {
			return parsed, true
		}
	}
	return 0, false
}

func normalizeAvatar(userimg any) string {
	raw, ok := userimg.(string)
	if !ok {
		return ""
	}
	v := strings.TrimSpace(raw)
	if v == "" {
		return ""
	}
	lower := strings.ToLower(v)
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") || strings.HasPrefix(v, "/") {
		return v
	}
	return "/" + v
}

// resolveAvatarURL resolves relative avatar paths against baseURL and downgrades
// same-host https:// URLs to http:// when the internal DooTask baseURL uses HTTP
// (e.g. force_https returning https://nginx/uploads/... while internal nginx listens on 80).
// External public https:// avatar URLs are preserved verbatim.
func (c *DooTaskClient) resolveAvatarURL(pathOrURL string) string {
	lower := strings.ToLower(pathOrURL)
	if !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
		if !strings.HasPrefix(pathOrURL, "/") {
			return c.baseURL + "/" + pathOrURL
		}
		return c.baseURL + pathOrURL
	}

	u, err := url.Parse(pathOrURL)
	if err != nil {
		return pathOrURL
	}
	base, err := url.Parse(c.baseURL)
	if err != nil {
		return pathOrURL
	}
	if strings.EqualFold(u.Scheme, "https") && strings.EqualFold(base.Scheme, "http") &&
		u.Hostname() != "" && strings.EqualFold(u.Hostname(), base.Hostname()) {
		if uPort := u.Port(); uPort == "" || uPort == "443" || uPort == base.Port() {
			u.Scheme = base.Scheme
			u.Host = base.Host
			return u.String()
		}
	}
	return pathOrURL
}

// FetchAvatarDataUri fetches the avatar image and encodes it as a data URI.
// Returns "" on any failure (avatar sync is best-effort).
func (c *DooTaskClient) FetchAvatarDataUri(ctx context.Context, pathOrURL string) string {
	if pathOrURL == "" {
		return ""
	}
	target := c.resolveAvatarURL(pathOrURL)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		c.logger.Warn("avatar fetch failed", "err", err.Error(), "pathOrUrl", pathOrURL)
		return ""
	}
	req.Header.Set("User-Agent", userAgent)

	resp, err := c.http.Do(req)
	if err != nil {
		c.logger.Warn("avatar fetch failed", "err", err.Error(), "pathOrUrl", pathOrURL)
		return ""
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, resp.Body)
		c.logger.Warn("avatar fetch failed", "status", resp.StatusCode, "pathOrUrl", pathOrURL)
		return ""
	}

	ct := resp.Header.Get("Content-Type")
	if ct == "" {
		ct = "image/png"
	}
	ct = strings.TrimSpace(strings.Split(ct, ";")[0])
	if !strings.HasPrefix(strings.ToLower(ct), "image/") {
		return ""
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxAvatarBytes))
	if err != nil || len(body) == 0 {
		if err != nil {
			c.logger.Warn("avatar fetch failed", "err", err.Error(), "pathOrUrl", pathOrURL)
		}
		return ""
	}

	return fmt.Sprintf("data:%s;base64,%s", ct, base64.StdEncoding.EncodeToString(body))
}
