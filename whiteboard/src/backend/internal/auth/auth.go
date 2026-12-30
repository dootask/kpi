package auth

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	dootask "github.com/dootask/tools/server/go"
	"github.com/dootask/whiteboard/internal/config"
	"github.com/dootask/whiteboard/internal/model"
)

type TokenVerifier func(ctx context.Context, token string) (*model.User, error)

type cachedEntry struct {
	user      model.User
	expiresAt time.Time
}

type Authenticator struct {
	cfg      *config.Config
	verifier TokenVerifier
	ttl      time.Duration

	mu    sync.RWMutex
	cache map[string]cachedEntry
}

func NewAuthenticator(cfg *config.Config, verifier TokenVerifier) *Authenticator {
	a := &Authenticator{
		cfg:   cfg,
		ttl:   60 * time.Second,
		cache: make(map[string]cachedEntry),
	}
	if verifier != nil {
		a.verifier = verifier
	} else {
		a.verifier = a.defaultVerify
	}
	return a
}

func (a *Authenticator) defaultVerify(_ context.Context, token string) (*model.User, error) {
	client := dootask.NewClient(
		token,
		dootask.WithServer(a.cfg.DooTaskServer),
		dootask.WithTimeout(10*time.Second),
	)
	info, err := client.GetUserInfo(true)
	if err != nil {
		return nil, err
	}
	if info == nil || info.UserID == 0 {
		return nil, fmt.Errorf("empty user info")
	}

	isSysAdmin := slices.Contains(info.Identity, "admin")
	nickname := strings.TrimSpace(info.Nickname)
	if nickname == "" {
		nickname = fmt.Sprintf("Member #%d", info.UserID)
	}

	u := &model.User{
		ID:            int64(info.UserID),
		Nickname:      nickname,
		Email:         strings.TrimSpace(info.Email),
		Avatar:        NormalizeAvatarURL(info.UserImg),
		IsSystemAdmin: isSysAdmin,
	}
	u.IsAdmin = a.IsAdmin(u)
	return u, nil
}

// NormalizeAvatarURL normalizes relative or internal-host avatar paths so the
// browser can load them safely under the host origin.
func NormalizeAvatarURL(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, "data:") {
		return s
	}
	if strings.HasPrefix(s, "//") {
		return s
	}
	if strings.HasPrefix(s, "http://") || strings.HasPrefix(s, "https://") {
		parsed, err := url.Parse(s)
		if err != nil {
			return s
		}
		host := strings.ToLower(parsed.Hostname())
		if host == "nginx" || host == "service" || host == "localhost" || host == "127.0.0.1" {
			if parsed.Path == "" {
				return ""
			}
			if parsed.RawQuery != "" {
				return parsed.Path + "?" + parsed.RawQuery
			}
			return parsed.Path
		}
		return s
	}
	if strings.HasPrefix(s, "/") {
		return s
	}
	return "/" + strings.TrimLeft(s, "/")
}

// ExtractBearerToken extracts the token from the Authorization: Bearer header.
// It never reads or trusts x-user-id headers.
func ExtractBearerToken(r *http.Request) string {
	h := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(h) < 7 {
		return ""
	}
	if !strings.EqualFold(h[:6], "Bearer") {
		return ""
	}
	if h[6] != ' ' && h[6] != '\t' {
		return ""
	}
	return strings.TrimSpace(h[7:])
}

func (a *Authenticator) ResolveToken(ctx context.Context, token string) (*model.User, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return nil, fmt.Errorf("missing token")
	}

	now := time.Now()
	a.mu.RLock()
	entry, ok := a.cache[token]
	a.mu.RUnlock()
	if ok && entry.expiresAt.After(now) {
		u := entry.user
		u.IsAdmin = a.IsAdmin(&u)
		return &u, nil
	}

	user, err := a.verifier(ctx, token)
	if err != nil || user == nil || user.ID <= 0 {
		if err == nil {
			err = fmt.Errorf("invalid token")
		}
		return nil, err
	}
	user.Avatar = NormalizeAvatarURL(user.Avatar)
	user.IsAdmin = a.IsAdmin(user)

	a.mu.Lock()
	for k, v := range a.cache {
		if !v.expiresAt.After(now) {
			delete(a.cache, k)
		}
	}
	a.cache[token] = cachedEntry{
		user:      *user,
		expiresAt: now.Add(a.ttl),
	}
	a.mu.Unlock()

	u := *user
	return &u, nil
}

func (a *Authenticator) ResolveRequest(r *http.Request) (*model.User, error) {
	token := ExtractBearerToken(r)
	if token == "" {
		return nil, fmt.Errorf("missing bearer token")
	}
	return a.ResolveToken(r.Context(), token)
}

func (a *Authenticator) IsAdmin(user *model.User) bool {
	if user == nil || user.ID <= 0 {
		return false
	}
	if len(a.cfg.AdminUserIDs) > 0 {
		return slices.Contains(a.cfg.AdminUserIDs, user.ID)
	}
	return user.IsSystemAdmin
}

type ctxKey struct{}

func WithUser(ctx context.Context, user *model.User) context.Context {
	return context.WithValue(ctx, ctxKey{}, user)
}

func UserFromContext(ctx context.Context) *model.User {
	u, _ := ctx.Value(ctxKey{}).(*model.User)
	return u
}
