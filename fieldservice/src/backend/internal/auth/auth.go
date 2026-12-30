package auth

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/dootask/fieldservice/internal/config"
	dootask "github.com/dootask/tools/server/go"
)

type User struct {
	UserID        int64    `json:"userId"`
	Nickname      string   `json:"nickname"`
	Email         string   `json:"email"`
	Avatar        string   `json:"avatar"`
	Identity      []string `json:"identity"`
	IsSystemAdmin bool     `json:"isSystemAdmin"`
	IsAdmin       bool     `json:"isAdmin"`
}

type Verifier func(ctx context.Context, token string) (*User, error)

type cacheEntry struct {
	user      User
	expiresAt time.Time
}

type Authenticator struct {
	cfg      *config.Config
	verifier Verifier
	ttl      time.Duration

	mu    sync.RWMutex
	cache map[string]cacheEntry
}

func NewAuthenticator(cfg *config.Config, verifier Verifier) *Authenticator {
	a := &Authenticator{
		cfg:   cfg,
		ttl:   60 * time.Second,
		cache: make(map[string]cacheEntry),
	}
	if verifier != nil {
		a.verifier = verifier
	} else {
		a.verifier = a.verifyWithHost
	}
	return a
}

func NormalizeAvatar(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	lower := strings.ToLower(s)
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "data:") {
		return s
	}
	if strings.HasPrefix(s, "//") {
		return "https:" + s
	}
	return "/" + strings.TrimLeft(s, "/")
}

func (a *Authenticator) verifyWithHost(_ context.Context, token string) (*User, error) {
	client := dootask.NewClient(
		token,
		dootask.WithServer(a.cfg.DooTaskServer),
		dootask.WithTimeout(10*time.Second),
	)
	info, err := client.GetUserInfo(true)
	if err != nil || info == nil || info.UserID == 0 {
		return nil, err
	}

	isSysAdmin := false
	for _, ident := range info.Identity {
		if strings.EqualFold(strings.TrimSpace(ident), "admin") {
			isSysAdmin = true
			break
		}
	}

	nickname := strings.TrimSpace(info.Nickname)
	if nickname == "" {
		nickname = strings.TrimSpace(info.Email)
	}

	u := &User{
		UserID:        int64(info.UserID),
		Nickname:      nickname,
		Email:         strings.TrimSpace(info.Email),
		Avatar:        NormalizeAvatar(info.UserImg),
		Identity:      info.Identity,
		IsSystemAdmin: isSysAdmin,
	}
	u.IsAdmin = a.isAdmin(u)
	return u, nil
}

func (a *Authenticator) isAdmin(u *User) bool {
	if u == nil || u.UserID <= 0 {
		return false
	}
	if len(a.cfg.AdminUserIDs) > 0 {
		for _, id := range a.cfg.AdminUserIDs {
			if id == u.UserID {
				return true
			}
		}
		return false
	}
	return u.IsSystemAdmin
}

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

func (a *Authenticator) Resolve(r *http.Request) *User {
	token := ExtractBearerToken(r)
	if token == "" {
		return nil
	}

	now := time.Now()
	a.mu.RLock()
	entry, ok := a.cache[token]
	a.mu.RUnlock()
	if ok && entry.expiresAt.After(now) {
		u := entry.user
		u.IsAdmin = a.isAdmin(&u)
		return &u
	}

	user, err := a.verifier(r.Context(), token)
	if err != nil || user == nil || user.UserID <= 0 {
		return nil
	}
	user.Avatar = NormalizeAvatar(user.Avatar)
	user.IsAdmin = a.isAdmin(user)

	a.mu.Lock()
	for k, v := range a.cache {
		if !v.expiresAt.After(now) {
			delete(a.cache, k)
		}
	}
	a.cache[token] = cacheEntry{
		user:      *user,
		expiresAt: now.Add(a.ttl),
	}
	a.mu.Unlock()

	cp := *user
	return &cp
}
