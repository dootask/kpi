package auth

import (
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	dootask "github.com/dootask/tools/server/go"
)

type User struct {
	UserID          int      `json:"userid"`
	Nickname        string   `json:"nickname"`
	Email           string   `json:"email"`
	Avatar          string   `json:"avatar"`
	IsAdmin         bool     `json:"isAdmin"`
	IsMockPublisher bool     `json:"isMockPublisher"`
	Identity        []string `json:"identity"`
}

type cachedUser struct {
	user      User
	expiresAt time.Time
}

type Authenticator struct {
	serverURL         string
	adminIDs          map[int]bool
	mockPublisherIDs  map[int]bool
	allowDev          bool

	mu    sync.RWMutex
	cache map[string]cachedUser
}

func NewAuthenticator(serverURL, adminIDsCSV, mockPublishersCSV string, allowDev bool) *Authenticator {
	if strings.TrimSpace(serverURL) == "" {
		serverURL = "http://nginx"
	}
	return &Authenticator{
		serverURL:        strings.TrimRight(serverURL, "/"),
		adminIDs:         parseIDSet(adminIDsCSV),
		mockPublisherIDs: parseIDSet(mockPublishersCSV),
		allowDev:         allowDev,
		cache:            make(map[string]cachedUser),
	}
}

func parseIDSet(raw string) map[int]bool {
	m := make(map[int]bool)
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ' ' || r == ';' || r == '\n' || r == '[' || r == ']' || r == '"'
	}) {
		if id, err := strconv.Atoi(strings.TrimSpace(part)); err == nil && id > 0 {
			m[id] = true
		}
	}
	return m
}

func normalizeAvatar(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, "{{RemoteURL}}/") {
		return "/" + strings.TrimPrefix(s, "{{RemoteURL}}/")
	}
	if strings.HasPrefix(s, "{{RemoteURL}}") {
		return "/" + strings.TrimPrefix(s, "{{RemoteURL}}")
	}
	for _, prefix := range []string{"http://nginx/", "http://127.0.0.1/", "http://localhost/"} {
		if strings.HasPrefix(s, prefix) {
			return "/" + strings.TrimPrefix(s, prefix)
		}
	}
	return s
}

func (a *Authenticator) Authenticate(r *http.Request) (*User, bool) {
	token := extractBearer(r)
	if token == "" {
		if a.allowDev {
			return a.devFallbackUser(r), true
		}
		return nil, false
	}

	now := time.Now()
	a.mu.RLock()
	if c, ok := a.cache[token]; ok && now.Before(c.expiresAt) {
		u := c.user
		a.mu.RUnlock()
		return &u, true
	}
	a.mu.RUnlock()

	client := dootask.NewClient(token, dootask.WithServer(a.serverURL), dootask.WithTimeout(8*time.Second))
	info, err := client.GetUserInfo()
	if err != nil || info == nil || info.UserID == 0 {
		if a.allowDev && strings.HasPrefix(token, "dev_") {
			return a.devFallbackUser(r), true
		}
		return nil, false
	}

	uid := int(info.UserID)
	isHostAdmin := false
	for _, idRole := range info.Identity {
		if strings.EqualFold(idRole, "admin") {
			isHostAdmin = true
			break
		}
	}
	isAdmin := isHostAdmin || (len(a.adminIDs) > 0 && a.adminIDs[uid])
	if len(a.adminIDs) == 0 && isHostAdmin {
		isAdmin = true
	}
	isMockPublisher := isAdmin || len(a.mockPublisherIDs) == 0 || a.mockPublisherIDs[uid]

	identity := info.Identity
	if identity == nil {
		identity = make([]string, 0)
	}

	u := User{
		UserID:          uid,
		Nickname:        info.Nickname,
		Email:           info.Email,
		Avatar:          normalizeAvatar(info.UserImg),
		IsAdmin:         isAdmin,
		IsMockPublisher: isMockPublisher,
		Identity:        identity,
	}
	if u.Nickname == "" {
		u.Nickname = "User #" + strconv.Itoa(uid)
	}

	a.mu.Lock()
	a.cache[token] = cachedUser{user: u, expiresAt: now.Add(60 * time.Second)}
	a.mu.Unlock()
	return &u, true
}

func (a *Authenticator) devFallbackUser(r *http.Request) *User {
	uid := 1
	name := "Dev Engineer"
	isAdmin := true
	isMockPub := true
	if v := r.Header.Get("X-Dev-User-Id"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			uid = n
			name = "Dev User #" + strconv.Itoa(n)
		}
	}
	if strings.EqualFold(r.Header.Get("X-Dev-Role"), "member") {
		isAdmin = false
	}
	if strings.EqualFold(r.Header.Get("X-Dev-Role"), "guest") {
		isAdmin = false
		isMockPub = false
	}
	identity := []string{"member"}
	if isAdmin {
		identity = []string{"admin"}
	}
	return &User{
		UserID:          uid,
		Nickname:        name,
		IsAdmin:         isAdmin,
		IsMockPublisher: isMockPub,
		Identity:        identity,
	}
}

func extractBearer(r *http.Request) string {
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") {
		return strings.TrimSpace(authz[7:])
	}
	if tk := strings.TrimSpace(r.Header.Get("Token")); tk != "" {
		return tk
	}
	return ""
}

func DevModeEnabled() bool {
	return strings.EqualFold(os.Getenv("API_LAB_DEV_MODE"), "true")
}
