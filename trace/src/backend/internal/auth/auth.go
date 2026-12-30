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

	dootask "github.com/dootask/tools/server/go"
	"github.com/dootask/trace/internal/config"
	"github.com/dootask/trace/internal/model"
)

type ctxKey struct{}

func WithUser(ctx context.Context, u *model.User) context.Context {
	return context.WithValue(ctx, ctxKey{}, u)
}

func FromContext(ctx context.Context) *model.User {
	if u, ok := ctx.Value(ctxKey{}).(*model.User); ok {
		return u
	}
	return nil
}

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

func NewAuthenticator(cfg *config.Config, database *sql.DB, verifier TokenVerifier) *Authenticator {
	a := &Authenticator{
		cfg:       cfg,
		db:        database,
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

// ExtractBearerToken strictly reads Authorization: Bearer <token>.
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
	if strings.Contains(s, "{{RemoteURL}}") {
		s = strings.ReplaceAll(s, "{{RemoteURL}}", "")
	}
	if strings.HasPrefix(lower, "http://nginx/") {
		return strings.TrimPrefix(s, "http://nginx")
	}
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") {
		u, err := url.Parse(s)
		if err != nil || u.Host == "" {
			return ""
		}
		if strings.EqualFold(u.Hostname(), "nginx") {
			if u.Path == "" {
				return ""
			}
			return u.Path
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
		Token:          token,
	}, nil
}

func (a *Authenticator) computeRoles(userID int64, isSystemAdmin bool, preset []string) ([]string, string, string) {
	roleSet := make(map[string]bool)
	for _, r := range preset {
		if r != "" {
			roleSet[r] = true
		}
	}
	var supplierScope, factoryScope string

	if slices.Contains(a.cfg.AdminUserIDs, userID) {
		roleSet[model.RoleAdmin] = true
		roleSet[model.RoleQuality] = true
		roleSet[model.RoleEngineer] = true
		roleSet[model.RoleOperator] = true
	}
	if slices.Contains(a.cfg.QualityUserIDs, userID) {
		roleSet[model.RoleQuality] = true
		roleSet[model.RoleEngineer] = true
	}
	if slices.Contains(a.cfg.EngineerUserIDs, userID) {
		roleSet[model.RoleEngineer] = true
	}
	if slices.Contains(a.cfg.OperatorUserIDs, userID) {
		roleSet[model.RoleOperator] = true
	}

	if a.db != nil {
		var rolesJSON, sScope, fScope string
		if err := a.db.QueryRow(`SELECT roles_json, supplier_scope, factory_scope FROM role_bindings WHERE user_id = ?`, userID).
			Scan(&rolesJSON, &sScope, &fScope); err == nil {
			supplierScope = strings.TrimSpace(sScope)
			factoryScope = strings.TrimSpace(fScope)
			var dbRoles []string
			if rolesJSON != "" && json.Unmarshal([]byte(rolesJSON), &dbRoles) == nil {
				for _, r := range dbRoles {
					if r != "" {
						roleSet[r] = true
					}
				}
			}
		}
	}

	if len(a.cfg.AdminUserIDs) == 0 && isSystemAdmin {
		roleSet[model.RoleAdmin] = true
		roleSet[model.RoleQuality] = true
		roleSet[model.RoleEngineer] = true
		roleSet[model.RoleOperator] = true
	}

	if len(roleSet) == 0 {
		roleSet[model.RoleOperator] = true
	}

	order := []string{
		model.RoleAdmin,
		model.RoleQuality,
		model.RoleEngineer,
		model.RoleOperator,
		model.RoleSupplierContact,
	}
	out := make([]string, 0, len(roleSet))
	for _, r := range order {
		if roleSet[r] {
			out = append(out, r)
		}
	}
	return out, supplierScope, factoryScope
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
		roles, sScope, fScope := a.computeRoles(u.ID, u.IsSystemAdmin, entry.user.Roles)
		u.Roles = roles
		if sScope != "" {
			u.SupplierScope = sScope
		}
		if fScope != "" {
			u.FactoryScope = fScope
		}
		return &u
	}

	user, err := a.verifier(r.Context(), token)
	if err != nil || user == nil || user.ID <= 0 {
		return nil
	}
	user.Avatar = NormalizeAvatar(user.Avatar)
	if user.DepartmentIDs == nil {
		user.DepartmentIDs = []int{}
	}
	presetRoles := slices.Clone(user.Roles)
	presetSupplier := user.SupplierScope
	presetFactory := user.FactoryScope
	roles, sScope, fScope := a.computeRoles(user.ID, user.IsSystemAdmin, presetRoles)
	user.Roles = roles
	if sScope != "" {
		user.SupplierScope = sScope
	} else {
		user.SupplierScope = presetSupplier
	}
	if fScope != "" {
		user.FactoryScope = fScope
	} else {
		user.FactoryScope = presetFactory
	}

	cached := *user
	cached.Roles = presetRoles
	cached.SupplierScope = presetSupplier
	cached.FactoryScope = presetFactory
	a.mu.Lock()
	for k, v := range a.userCache {
		if !v.expiresAt.After(now) {
			delete(a.userCache, k)
		}
	}
	a.userCache[token] = cachedUser{
		user:      cached,
		expiresAt: now.Add(a.ttl),
	}
	a.mu.Unlock()

	u := *user
	u.Token = token
	return &u
}

func (a *Authenticator) FetchDepartments(token string, user *model.User) []model.Department {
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
			parsed := parseDepartmentsJSON(raw)
			if len(parsed) > 0 {
				depts = parsed
				break
			}
		}
	}

	if len(depts) == 0 {
		if list, err := client.GetUserDepartments(); err == nil && len(list) > 0 {
			for _, d := range list {
				if d.ID > 0 {
					depts = append(depts, model.Department{
						ID:       d.ID,
						Name:     strings.TrimSpace(d.Name),
						ParentID: d.ParentID,
					})
				}
			}
		}
	}

	if len(depts) == 0 && user != nil && len(user.DepartmentIDs) > 0 {
		names := strings.Split(user.DepartmentName, ",")
		for i, id := range user.DepartmentIDs {
			name := "Department #" + strconv.Itoa(id)
			if i < len(names) && strings.TrimSpace(names[i]) != "" {
				name = strings.TrimSpace(names[i])
			}
			depts = append(depts, model.Department{ID: id, Name: name})
		}
	}
	if depts == nil {
		depts = []model.Department{}
	}

	a.mu.Lock()
	a.deptCache[token] = cachedDepts{
		depts:     depts,
		expiresAt: now.Add(2 * time.Minute),
	}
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
