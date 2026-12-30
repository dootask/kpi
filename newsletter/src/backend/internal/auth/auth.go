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

	"github.com/dootask/newsletter/internal/config"
	"github.com/dootask/newsletter/internal/model"
	dootask "github.com/dootask/tools/server/go"
)

type TokenVerifier func(ctx context.Context, token string) (*model.User, error)

type cachedUser struct {
	user      model.User
	expiresAt time.Time
}

type cachedDepts struct {
	depts     []model.Department
	expiresAt time.Time
}

type Authenticator struct {
	cfg      *config.Config
	db       *sql.DB
	verifier TokenVerifier
	ttl      time.Duration

	mu        sync.RWMutex
	userCache map[string]cachedUser
	deptCache map[string]cachedDepts
}

func NewAuthenticator(cfg *config.Config, sqlDB *sql.DB, verifier TokenVerifier) *Authenticator {
	a := &Authenticator{
		cfg:       cfg,
		db:        sqlDB,
		ttl:       60 * time.Second,
		userCache: make(map[string]cachedUser),
		deptCache: make(map[string]cachedDepts),
	}
	if verifier != nil {
		a.verifier = verifier
	} else {
		a.verifier = a.defaultVerify
	}
	return a
}

// ExtractBearerToken strictly extracts the token from Authorization: Bearer <token>.
// Client-supplied x-user-id headers are NEVER trusted.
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

func (a *Authenticator) loadRoles(ws, dom string, userID int64, isAdmin bool) []string {
	roles := make([]string, 0, 5)
	if isAdmin {
		roles = append(roles, "admin", "editor", "list_admin", "reviewer", "ops")
	}
	if a.db != nil {
		rows, err := a.db.Query(
			`SELECT role FROM role_bindings WHERE workspace_id = ? AND domain_id = ? AND user_id = ?`,
			ws, dom, userID,
		)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var r string
				if err := rows.Scan(&r); err == nil && r != "" {
					if !slices.Contains(roles, r) {
						roles = append(roles, r)
					}
				}
			}
		}
	}
	if len(roles) == 0 {
		roles = append(roles, "editor")
	}
	return roles
}

func isAICallerRequest(r *http.Request) bool {
	for _, h := range []string{"X-DooTask-AI-Caller", "X-AI-Caller", "X-AI-Agent"} {
		v := strings.TrimSpace(r.Header.Get(h))
		if strings.EqualFold(v, "true") || v == "1" {
			return true
		}
	}
	return false
}

func (a *Authenticator) ResolveRequestUser(r *http.Request) *model.User {
	token := ExtractBearerToken(r)
	if token == "" {
		return nil
	}
	aiFlag := isAICallerRequest(r)

	now := time.Now()
	a.mu.RLock()
	entry, ok := a.userCache[token]
	a.mu.RUnlock()
	if ok && entry.expiresAt.After(now) {
		u := entry.user
		u.Token = token
		u.IsAI = u.IsAI || aiFlag
		u.IsAdmin = a.computeIsAdmin(u.ID, u.IsSystemAdmin)
		if u.WorkspaceID == "" {
			u.WorkspaceID = "default"
		}
		if u.DomainID == "" {
			u.DomainID = "default"
		}
		if len(u.Roles) == 0 {
			u.Roles = a.loadRoles(u.WorkspaceID, u.DomainID, u.ID, u.IsAdmin)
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
	if len(user.Roles) == 0 {
		user.Roles = a.loadRoles(user.WorkspaceID, user.DomainID, user.ID, user.IsAdmin)
	}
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
	u.IsAI = u.IsAI || aiFlag
	return &u
}

func (a *Authenticator) FetchDepartments(token string) []model.Department {
	if token == "" {
		return []model.Department{}
	}
	now := time.Now()
	a.mu.RLock()
	entry, ok := a.deptCache[token]
	a.mu.RUnlock()
	if ok && entry.expiresAt.After(now) {
		return entry.depts
	}
	client := dootask.NewClient(
		token,
		dootask.WithServer(a.cfg.HostServer),
		dootask.WithTimeout(8*time.Second),
	)
	var depts []model.Department
	for _, endpoint := range []string{"/api/contacts/departments", "/api/users/department/lists"} {
		var raw json.RawMessage
		if err := client.NewGetRequest(endpoint, nil, &raw); err == nil && len(raw) > 0 {
			if parsed := parseDepartmentsJSON(raw); len(parsed) > 0 {
				depts = parsed
				break
			}
		}
	}
	if depts == nil {
		depts = []model.Department{}
	}
	a.mu.Lock()
	a.deptCache[token] = cachedDepts{depts: depts, expiresAt: now.Add(2 * time.Minute)}
	a.mu.Unlock()
	return depts
}

type rawDeptNode struct {
	ID          int           `json:"id"`
	Name        string        `json:"name"`
	ParentID    int           `json:"parent_id"`
	Level       *int          `json:"level"`
	MemberCount int           `json:"member_count"`
	TotalCount  int           `json:"total_count"`
	Children    []rawDeptNode `json:"children"`
}

func parseDepartmentsJSON(raw json.RawMessage) []model.Department {
	var arr []rawDeptNode
	if err := json.Unmarshal(raw, &arr); err == nil && len(arr) > 0 {
		return flattenDeptNodes(arr, 0)
	}
	var obj struct {
		Departments []rawDeptNode `json:"departments"`
		List        []rawDeptNode `json:"list"`
		Data        []rawDeptNode `json:"data"`
	}
	if err := json.Unmarshal(raw, &obj); err == nil {
		if len(obj.Departments) > 0 {
			return flattenDeptNodes(obj.Departments, 0)
		}
		if len(obj.List) > 0 {
			return flattenDeptNodes(obj.List, 0)
		}
		if len(obj.Data) > 0 {
			return flattenDeptNodes(obj.Data, 0)
		}
	}
	return nil
}

func flattenDeptNodes(nodes []rawDeptNode, depth int) []model.Department {
	var out []model.Department
	for _, n := range nodes {
		if n.ID > 0 {
			lvl := depth
			if n.Level != nil {
				lvl = *n.Level
			}
			count := n.TotalCount
			if count == 0 {
				count = n.MemberCount
			}
			out = append(out, model.Department{
				ID:          n.ID,
				Name:        strings.TrimSpace(n.Name),
				ParentID:    n.ParentID,
				Level:       lvl,
				MemberCount: count,
			})
		}
		if len(n.Children) > 0 {
			out = append(out, flattenDeptNodes(n.Children, depth+1)...)
		}
	}
	return out
}

type ctxKey struct{}

func WithUser(ctx context.Context, u *model.User) context.Context {
	return context.WithValue(ctx, ctxKey{}, u)
}

func UserFromContext(ctx context.Context) *model.User {
	u, _ := ctx.Value(ctxKey{}).(*model.User)
	return u
}
