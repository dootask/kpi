package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dootask/planogram/internal/config"
	"github.com/dootask/planogram/internal/model"
	dootask "github.com/dootask/tools/server/go"
)

type TokenVerifier func(ctx context.Context, token string) (*model.User, error)

type cachedUser struct {
	user      model.User
	expiresAt time.Time
}

type Authenticator struct {
	cfg      *config.Config
	db       *sql.DB
	verifier TokenVerifier
	ttl      time.Duration

	mu        sync.RWMutex
	userCache map[string]cachedUser
}

func NewAuthenticator(cfg *config.Config, sqlDB *sql.DB, verifier TokenVerifier) *Authenticator {
	a := &Authenticator{
		cfg:       cfg,
		db:        sqlDB,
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

func ExtractBearerToken(r *http.Request) string {
	h := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(h) < 7 || !strings.EqualFold(h[:6], "Bearer") {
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
		nickname = "Member #" + strconv.FormatInt(uid, 10)
	}
	return &model.User{
		ID:             uid,
		Nickname:       nickname,
		Email:          strings.TrimSpace(info.Email),
		Avatar:         NormalizeAvatar(info.UserImg),
		Profession:     strings.TrimSpace(info.Profession),
		DepartmentIDs:  depts,
		DepartmentName: strings.TrimSpace(info.DepartmentName),
		WorkspaceID:    "default",
		DomainID:       "default",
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

func (a *Authenticator) loadScopes(ws, dom string, userID int64, isAdmin bool) ([]string, []string, []string) {
	roles := make([]string, 0, 4)
	regions := make([]string, 0, 4)
	stores := make([]string, 0, 4)
	if isAdmin {
		roles = append(roles, "admin", "merchandiser", "supervisor", "store_manager", "executor", "verifier")
		regions = append(regions, "*")
	}
	if a.db != nil {
		rows, err := a.db.Query(
			`SELECT role, region_ids_json, store_ids_json FROM role_bindings WHERE workspace_id = ? AND domain_id = ? AND user_id = ?`,
			ws, dom, userID,
		)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var r, regJSON, stJSON string
				if err := rows.Scan(&r, &regJSON, &stJSON); err == nil {
					if r != "" && !slices.Contains(roles, r) {
						roles = append(roles, r)
					}
					var regs []string
					if json.Unmarshal([]byte(regJSON), &regs) == nil {
						for _, rg := range regs {
							if rg != "" && !slices.Contains(regions, rg) {
								regions = append(regions, rg)
							}
						}
					}
					var sts []string
					if json.Unmarshal([]byte(stJSON), &sts) == nil {
						for _, st := range sts {
							if st != "" && !slices.Contains(stores, st) {
								stores = append(stores, st)
							}
						}
					}
				}
			}
		}
	}
	if len(roles) == 0 {
		roles = append(roles, "executor")
	}
	if len(regions) == 0 && !isAdmin {
		// Default fallback for non-bound workspace members so they can see demo region unless explicitly restricted
		var anyBinding int
		if a.db != nil {
			_ = a.db.QueryRow(`SELECT COUNT(1) FROM role_bindings WHERE workspace_id = ? AND domain_id = ? AND user_id = ?`, ws, dom, userID).Scan(&anyBinding)
		}
		if anyBinding == 0 {
			regions = append(regions, "east-china")
		}
	}
	return roles, regions, stores
}

func (a *Authenticator) ResolveRequestUser(r *http.Request) *model.User {
	token := ExtractBearerToken(r)
	if token == "" {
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
		if u.WorkspaceID == "" {
			u.WorkspaceID = "default"
		}
		if u.DomainID == "" {
			u.DomainID = "default"
		}
		if len(u.Roles) == 0 || len(u.RegionIDs) == 0 {
			u.Roles, u.RegionIDs, u.StoreIDs = a.loadScopes(u.WorkspaceID, u.DomainID, u.ID, u.IsAdmin)
		}
		return &u
	}

	user, err := a.verifier(r.Context(), token)
	if err != nil || user == nil || user.ID <= 0 {
		return nil
	}
	user.Avatar = NormalizeAvatar(user.Avatar)
	if user.WorkspaceID == "" {
		user.WorkspaceID = "default"
	}
	if user.DomainID == "" {
		user.DomainID = "default"
	}
	user.IsAdmin = a.computeIsAdmin(user.ID, user.IsSystemAdmin)
	if len(user.Roles) == 0 && len(user.RegionIDs) == 0 {
		user.Roles, user.RegionIDs, user.StoreIDs = a.loadScopes(user.WorkspaceID, user.DomainID, user.ID, user.IsAdmin)
	}
	if user.DepartmentIDs == nil {
		user.DepartmentIDs = []int{}
	}
	if user.StoreIDs == nil {
		user.StoreIDs = []string{}
	}
	if user.RegionIDs == nil {
		user.RegionIDs = []string{}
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

func (a *Authenticator) InvalidateCache() {
	a.mu.Lock()
	a.userCache = make(map[string]cachedUser)
	a.mu.Unlock()
}

type ctxKey struct{}

func WithUser(ctx context.Context, u *model.User) context.Context {
	return context.WithValue(ctx, ctxKey{}, u)
}

func UserFromContext(ctx context.Context) *model.User {
	u, _ := ctx.Value(ctxKey{}).(*model.User)
	return u
}
