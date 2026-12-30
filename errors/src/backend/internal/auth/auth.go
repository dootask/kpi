package auth

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dootask/errors/internal/config"
	"github.com/dootask/errors/internal/model"
	dootask "github.com/dootask/tools/server/go"
)

type TokenVerifier func(ctx context.Context, token string) (*model.User, error)

type cachedUser struct {
	user      model.User
	expiresAt time.Time
}

type Authenticator struct {
	cfg      *config.Config
	verifier TokenVerifier
	ttl      time.Duration

	mu        sync.RWMutex
	userCache map[string]cachedUser
}

func NewAuthenticator(cfg *config.Config, verifier TokenVerifier) *Authenticator {
	a := &Authenticator{
		cfg:       cfg,
		ttl:       60 * time.Second,
		userCache: make(map[string]cachedUser),
	}
	if verifier != nil {
		a.verifier = verifier
	} else {
		a.verifier = a.defaultVerify
	}
	return a
}

// ExtractBearerToken extracts strictly from Authorization: Bearer <token>.
// Never trusts x-user-id or query string tokens.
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

func NormalizeAvatar(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	lower := strings.ToLower(s)
	if strings.HasPrefix(lower, "javascript:") || strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "vbscript:") {
		return ""
	}
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") {
		u, err := url.Parse(s)
		if err != nil || u.Host == "" {
			return ""
		}
		return u.String()
	}
	if strings.HasPrefix(s, "//") {
		return "https:" + s
	}
	if !strings.HasPrefix(s, "/") {
		return "/" + s
	}
	return s
}

func (a *Authenticator) defaultVerify(_ context.Context, token string) (*model.User, error) {
	client := dootask.NewClient(
		token,
		dootask.WithServer(a.cfg.HostServer),
		dootask.WithTimeout(10*time.Second),
	)
	info, err := client.GetUserInfo(true)
	if err != nil || info == nil || info.UserID == 0 {
		return nil, err
	}
	isSysAdmin := slices.Contains(info.Identity, "admin")
	depts := make([]int, 0, len(info.Department))
	for _, d := range info.Department {
		if d > 0 {
			depts = append(depts, d)
		}
	}
	uid := int64(info.UserID)
	nickname := strings.TrimSpace(info.Nickname)
	if nickname == "" {
		nickname = "User #" + strconv.FormatInt(uid, 10)
	}
	return &model.User{
		ID:             uid,
		Nickname:       nickname,
		Email:          strings.TrimSpace(info.Email),
		Avatar:         NormalizeAvatar(info.UserImg),
		Profession:     strings.TrimSpace(info.Profession),
		DepartmentIDs:  depts,
		DepartmentName: strings.TrimSpace(info.DepartmentName),
		IsSystemAdmin:  isSysAdmin,
		IsAdmin:        a.computeIsAdmin(uid, isSysAdmin),
		Token:          token,
	}, nil
}

func (a *Authenticator) computeIsAdmin(userID int64, isSystemAdmin bool) bool {
	if len(a.cfg.AdminUserIDs) > 0 {
		return slices.Contains(a.cfg.AdminUserIDs, userID)
	}
	return isSystemAdmin
}

func (a *Authenticator) ResolveRequestUser(r *http.Request) *model.User {
	token := ExtractBearerToken(r)
	if token == "" {
		if a.cfg.DevUserID > 0 {
			return &model.User{
				ID:            a.cfg.DevUserID,
				Nickname:      "Local Dev",
				DepartmentIDs: []int{},
				IsSystemAdmin: true,
				IsAdmin:       true,
			}
		}
		return nil
	}
	now := time.Now()
	a.mu.RLock()
	entry, ok := a.userCache[token]
	a.mu.RUnlock()
	if ok && entry.expiresAt.After(now) {
		u := entry.user
		u.Token = token
		u.IsAdmin = a.computeIsAdmin(u.ID, u.IsSystemAdmin)
		return &u
	}

	user, err := a.verifier(r.Context(), token)
	if err != nil || user == nil || user.ID <= 0 {
		return nil
	}
	user.Avatar = NormalizeAvatar(user.Avatar)
	user.IsAdmin = a.computeIsAdmin(user.ID, user.IsSystemAdmin)
	if user.DepartmentIDs == nil {
		user.DepartmentIDs = []int{}
	}

	a.mu.Lock()
	for k, v := range a.userCache {
		if !v.expiresAt.After(now) {
			delete(a.userCache, k)
		}
	}
	a.userCache[token] = cachedUser{
		user:      *user,
		expiresAt: now.Add(a.ttl),
	}
	a.mu.Unlock()

	u := *user
	u.Token = token
	return &u
}

func (a *Authenticator) SendGroupNotice(token string, dialogID int, text string) error {
	if dialogID <= 0 || strings.TrimSpace(text) == "" || token == "" {
		return nil
	}
	client := dootask.NewClient(
		token,
		dootask.WithServer(a.cfg.HostServer),
		dootask.WithTimeout(10*time.Second),
	)
	return client.SendMessage(dootask.SendMessageRequest{
		DialogID: dialogID,
		Text:     text,
		TextType: "md",
	})
}

func (a *Authenticator) FetchUsersBasic(token string, userIDs []int) ([]dootask.UserBasic, error) {
	if token == "" || len(userIDs) == 0 {
		return nil, nil
	}
	client := dootask.NewClient(
		token,
		dootask.WithServer(a.cfg.HostServer),
		dootask.WithTimeout(10*time.Second),
	)
	return client.GetUsersBasic(userIDs)
}
