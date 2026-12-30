package auth

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dootask/asset-hub/internal/config"
	"github.com/dootask/asset-hub/internal/dootask"
)

type RequestUser struct {
	ID            string
	NumericID     int64
	Nickname      string
	Email         string
	IsSystemAdmin bool
	Token         string
	Locale        string
}

type TokenVerifier func(ctx context.Context, token string, r *http.Request) (*RequestUser, error)

type cachedEntry struct {
	user      RequestUser
	expiresAt time.Time
}

type Authenticator struct {
	cfg      *config.Config
	verifier TokenVerifier
	ttl      time.Duration

	mu             sync.RWMutex
	cache          map[string]cachedEntry
	knownSysAdmins map[string]bool
}

func NewAuthenticator(cfg *config.Config, verifier TokenVerifier) *Authenticator {
	a := &Authenticator{
		cfg:            cfg,
		ttl:            60 * time.Second,
		cache:          make(map[string]cachedEntry),
		knownSysAdmins: make(map[string]bool),
	}
	if verifier != nil {
		a.verifier = verifier
	} else {
		a.verifier = a.defaultVerify
	}
	return a
}

func (a *Authenticator) defaultVerify(ctx context.Context, token string, r *http.Request) (*RequestUser, error) {
	server := dootask.ResolveServerFromRequest(r, a.cfg.Env, a.cfg.DooTaskServerURL)
	client := dootask.NewClient(token, server)
	if client == nil {
		return nil, nil
	}
	info, err := client.GetUserInfo(ctx)
	if err != nil || info == nil || info.UserID == 0 {
		return nil, err
	}
	isSysAdmin := false
	for _, ident := range info.Identity {
		if ident == "admin" {
			isSysAdmin = true
			break
		}
	}
	return &RequestUser{
		ID:            strconv.FormatInt(info.UserID, 10),
		NumericID:     info.UserID,
		Nickname:      info.Nickname,
		Email:         info.Email,
		IsSystemAdmin: isSysAdmin,
		Token:         token,
	}, nil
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

func (a *Authenticator) ResolveRequestUser(r *http.Request) *RequestUser {
	locale := strings.TrimSpace(r.Header.Get("X-User-Locale"))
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
		u.Token = token
		u.Locale = locale
		return &u
	}

	user, err := a.verifier(r.Context(), token, r)
	if err != nil || user == nil || user.ID == "" {
		return nil
	}
	if user.NumericID == 0 {
		if n, err := strconv.ParseInt(user.ID, 10, 64); err == nil {
			user.NumericID = n
		}
	}

	a.mu.Lock()
	// Sweep expired entries lazily
	for k, v := range a.cache {
		if !v.expiresAt.After(now) {
			delete(a.cache, k)
		}
	}
	a.cache[token] = cachedEntry{
		user:      *user,
		expiresAt: now.Add(a.ttl),
	}
	if user.IsSystemAdmin {
		a.knownSysAdmins[strings.TrimSpace(user.ID)] = true
	}
	a.mu.Unlock()

	u := *user
	u.Token = token
	u.Locale = locale
	return &u
}

func (a *Authenticator) IsAdmin(user *RequestUser) bool {
	if user == nil || user.ID == "" {
		return false
	}
	numID, err := strconv.ParseInt(strings.TrimSpace(user.ID), 10, 64)
	if err != nil {
		return false
	}
	if len(a.cfg.AdminUserIDs) > 0 {
		for _, id := range a.cfg.AdminUserIDs {
			if id == numID {
				return true
			}
		}
		return false
	}
	return user.IsSystemAdmin
}

func (a *Authenticator) IsApprover(user *RequestUser) bool {
	if user == nil || user.ID == "" || len(a.cfg.ApproverUserIDs) == 0 {
		return false
	}
	numID, err := strconv.ParseInt(strings.TrimSpace(user.ID), 10, 64)
	if err != nil {
		return false
	}
	for _, id := range a.cfg.ApproverUserIDs {
		if id == numID {
			return true
		}
	}
	return false
}

func (a *Authenticator) CanApprove(user *RequestUser) bool {
	return a.IsAdmin(user) || a.IsApprover(user)
}

func (a *Authenticator) IsAdminID(userID string) bool {
	trimmed := strings.TrimSpace(userID)
	if trimmed == "" {
		return false
	}
	numID, err := strconv.ParseInt(trimmed, 10, 64)
	if err != nil {
		return false
	}
	if len(a.cfg.AdminUserIDs) > 0 {
		for _, id := range a.cfg.AdminUserIDs {
			if id == numID {
				return true
			}
		}
		return false
	}
	a.mu.RLock()
	ok := a.knownSysAdmins[trimmed]
	a.mu.RUnlock()
	return ok
}

func (a *Authenticator) IsApproverID(userID string) bool {
	trimmed := strings.TrimSpace(userID)
	if trimmed == "" || len(a.cfg.ApproverUserIDs) == 0 {
		return false
	}
	numID, err := strconv.ParseInt(trimmed, 10, 64)
	if err != nil {
		return false
	}
	for _, id := range a.cfg.ApproverUserIDs {
		if id == numID {
			return true
		}
	}
	return false
}

type ctxKey struct{}

func WithUser(ctx context.Context, user *RequestUser) context.Context {
	return context.WithValue(ctx, ctxKey{}, user)
}

func UserFromContext(ctx context.Context) *RequestUser {
	u, _ := ctx.Value(ctxKey{}).(*RequestUser)
	return u
}
