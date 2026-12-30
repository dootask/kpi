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

	dootask "github.com/dootask/tools/server/go"
	"github.com/dootask/vuln/internal/config"
	"github.com/dootask/vuln/internal/model"
)

type TokenVerifier func(ctx context.Context, token string) (*model.User, error)
type RoleResolver func(userID int64) (role string, systemIDs []string, found bool)

type cachedUser struct {
	user      model.User
	expiresAt time.Time
}

type Authenticator struct {
	cfg          *config.Config
	verifier     TokenVerifier
	roleResolver RoleResolver
	ttl          time.Duration

	mu        sync.RWMutex
	userCache map[string]cachedUser
}

func NewAuthenticator(cfg *config.Config, verifier TokenVerifier, roleResolver RoleResolver) *Authenticator {
	a := &Authenticator{
		cfg:          cfg,
		roleResolver: roleResolver,
		ttl:          60 * time.Second,
		userCache:    make(map[string]cachedUser),
	}
	if verifier != nil {
		a.verifier = verifier
	} else {
		a.verifier = a.defaultVerify
	}
	return a
}

// ExtractBearerToken strictly extracts Authorization: Bearer <token>.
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

func PermissionsForRole(role string) model.Permissions {
	switch role {
	case "security_admin":
		return model.Permissions{
			CanManageSettings:   true,
			CanManageSystems:    true,
			CanImportScans:      true,
			CanTriage:           true,
			CanAssign:           true,
			CanRemediate:        true,
			CanVerifyRetest:     true,
			CanRequestException: true,
			CanApproveException: true,
			CanApproveExtension: true,
			CanMergeSplit:       true,
			CanReopen:           true,
			CanExport:           true,
			CanViewAudit:        true,
			CanReadAllSystems:   true,
		}
	case "security_ops":
		return model.Permissions{
			CanManageSettings:   false,
			CanManageSystems:    true,
			CanImportScans:      true,
			CanTriage:           true,
			CanAssign:           true,
			CanRemediate:        false,
			CanVerifyRetest:     true,
			CanRequestException: true,
			CanApproveException: true,
			CanApproveExtension: true,
			CanMergeSplit:       true,
			CanReopen:           true,
			CanExport:           true,
			CanViewAudit:        true,
			CanReadAllSystems:   true,
		}
	case "system_owner":
		return model.Permissions{
			CanAssign:           true,
			CanRemediate:        true,
			CanRequestException: true,
			CanExport:           true,
			CanReadAllSystems:   false,
		}
	case "fixer":
		return model.Permissions{
			CanRemediate:        true,
			CanRequestException: true,
			CanReadAllSystems:   false,
		}
	case "verifier":
		return model.Permissions{
			CanVerifyRetest:   true,
			CanReopen:         true,
			CanReadAllSystems: false,
		}
	case "auditor":
		return model.Permissions{
			CanViewAudit:      true,
			CanExport:         true,
			CanReadAllSystems: false,
		}
	default: // viewer (least privilege: scoped systems only, no mutations)
		return model.Permissions{
			CanReadAllSystems: false,
		}
	}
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

func (a *Authenticator) hydrateRole(r *http.Request, u *model.User) {
	u.IsAdmin = a.computeIsAdmin(u.ID, u.IsSystemAdmin)
	role := "viewer"
	scoped := u.ScopedSystems

	if u.IsAdmin {
		role = "security_admin"
	}
	if a.roleResolver != nil {
		if assigned, sysIDs, ok := a.roleResolver(u.ID); ok {
			if !u.IsAdmin && assigned != "" {
				role = assigned
			}
			if len(sysIDs) > 0 {
				scoped = sysIDs
			}
		}
	}
	if u.Role != "" && !u.IsAdmin && role == "viewer" {
		role = u.Role
	}
	u.AssignedRole = role

	effectiveRole := role
	if u.IsAdmin {
		if preview := strings.TrimSpace(r.Header.Get("X-Vuln-Role-Preview")); preview != "" {
			switch preview {
			case "security_admin", "security_ops", "system_owner", "fixer", "verifier", "auditor", "viewer":
				effectiveRole = preview
			}
		}
	}
	u.Role = effectiveRole
	if scoped == nil {
		scoped = []string{}
	}
	u.ScopedSystems = scoped
	u.Permissions = PermissionsForRole(effectiveRole)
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
		a.hydrateRole(r, &u)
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
	a.hydrateRole(r, &u)
	return &u
}

type ctxKey struct{}

func WithUser(ctx context.Context, u *model.User) context.Context {
	return context.WithValue(ctx, ctxKey{}, u)
}

func UserFromContext(ctx context.Context) *model.User {
	u, _ := ctx.Value(ctxKey{}).(*model.User)
	return u
}
