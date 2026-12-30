package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dootask/proof/internal/config"
	"github.com/dootask/proof/internal/model"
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
	verifier TokenVerifier
	ttl      time.Duration

	mu        sync.RWMutex
	userCache map[string]cachedUser
	deptCache map[string]cachedDepts
}

func NewAuthenticator(cfg *config.Config, verifier TokenVerifier) *Authenticator {
	a := &Authenticator{
		cfg:       cfg,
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

// SignMediaTicket issues a short-lived HMAC-signed ticket scoped strictly to (userID, versionID, expiry)
// so browser <img>/<video> Range requests can authenticate without exposing the app Bearer token in URLs.
// Every media request still re-checks live project membership and version status in the database.
func (a *Authenticator) SignMediaTicket(userID int64, versionID string, ttl time.Duration) string {
	exp := time.Now().Add(ttl).Unix()
	payload := fmt.Sprintf("%d:%s:%d", userID, versionID, exp)
	mac := hmac.New(sha256.New, []byte(a.cfg.AppSecret))
	mac.Write([]byte("proof-media:" + payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + sig
}

// VerifyMediaTicket validates a media ticket and returns the authenticated userID if valid for versionID.
func (a *Authenticator) VerifyMediaTicket(ticket, expectedVersionID string) (int64, bool) {
	parts := strings.Split(ticket, ".")
	if len(parts) != 2 {
		return 0, false
	}
	rawPayload, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return 0, false
	}
	mac := hmac.New(sha256.New, []byte(a.cfg.AppSecret))
	mac.Write([]byte("proof-media:" + string(rawPayload)))
	expectedSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expectedSig)) {
		return 0, false
	}
	segs := strings.Split(string(rawPayload), ":")
	if len(segs) != 3 {
		return 0, false
	}
	uid, err1 := strconv.ParseInt(segs[0], 10, 64)
	exp, err2 := strconv.ParseInt(segs[2], 10, 64)
	if err1 != nil || err2 != nil || uid <= 0 {
		return 0, false
	}
	if segs[1] != expectedVersionID || time.Now().Unix() > exp {
		return 0, false
	}
	return uid, true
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
