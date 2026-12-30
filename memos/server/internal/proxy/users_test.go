package proxy

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

type mockMemosAccount struct {
	Username    string
	Password    string
	Role        string
	DisplayName string
	Email       string
	AvatarURL   string
	Locale      string
	Theme       string
}

type mockMemosBackend struct {
	mu       sync.Mutex
	accounts map[string]*mockMemosAccount
	tokens   map[string]string // token -> username
	seq      int
}

func newMockMemosBackend() *mockMemosBackend {
	return &mockMemosBackend{
		accounts: make(map[string]*mockMemosAccount),
		tokens:   make(map[string]string),
	}
}

func (b *mockMemosBackend) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/instance/profile", func(w http.ResponseWriter, r *http.Request) {
		b.mu.Lock()
		defer b.mu.Unlock()
		var admin *MemosUser
		for _, a := range b.accounts {
			if a.Role == "ADMIN" || a.Role == "HOST" {
				admin = &MemosUser{Name: "users/" + a.Username, Username: a.Username, Role: a.Role}
				break
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"version": "0.29.0", "admin": admin})
	})
	mux.HandleFunc("/api/v1/auth/signin", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			PasswordCredentials struct {
				Username string `json:"username"`
				Password string `json:"password"`
			} `json:"passwordCredentials"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		b.mu.Lock()
		defer b.mu.Unlock()
		acc, ok := b.accounts[req.PasswordCredentials.Username]
		if !ok || acc.Password != req.PasswordCredentials.Password {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"message":"invalid credentials"}`))
			return
		}
		b.seq++
		tok := "tok-" + acc.Username + "-" + string(rune('a'+b.seq%26))
		b.tokens[tok] = acc.Username
		w.Header().Set("Grpc-Metadata-Set-Cookie", "memos_refresh=refresh-"+acc.Username+"; Path=/; HttpOnly")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"user": MemosUser{
				Name:        "users/" + acc.Username,
				Username:    acc.Username,
				Role:        acc.Role,
				Email:       acc.Email,
				DisplayName: acc.DisplayName,
				AvatarURL:   acc.AvatarURL,
			},
			"accessToken":          tok,
			"accessTokenExpiresAt": "2026-12-31T23:59:59Z",
		})
	})
	mux.HandleFunc("/api/v1/users", func(w http.ResponseWriter, r *http.Request) {
		var in CreateUserInput
		_ = json.NewDecoder(r.Body).Decode(&in)
		b.mu.Lock()
		defer b.mu.Unlock()
		if _, exists := b.accounts[in.Username]; exists {
			w.WriteHeader(http.StatusConflict)
			_, _ = w.Write([]byte(`{"message":"user already exists"}`))
			return
		}
		role := "USER"
		if len(b.accounts) == 0 {
			role = "ADMIN"
		}
		acc := &mockMemosAccount{
			Username:    in.Username,
			Password:    in.Password,
			Role:        role,
			DisplayName: in.DisplayName,
			Email:       in.Email,
		}
		b.accounts[in.Username] = acc
		_ = json.NewEncoder(w).Encode(MemosUser{
			Name:        "users/" + acc.Username,
			Username:    acc.Username,
			Role:        acc.Role,
			Email:       acc.Email,
			DisplayName: acc.DisplayName,
		})
	})
	mux.HandleFunc("/api/v1/users/", func(w http.ResponseWriter, r *http.Request) {
		rest := strings.TrimPrefix(r.URL.Path, "/api/v1/users/")
		bearer := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")

		b.mu.Lock()
		defer b.mu.Unlock()
		callerName, ok := b.tokens[bearer]
		if !ok {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		caller := b.accounts[callerName]

		if strings.HasSuffix(rest, "/settings/GENERAL") {
			uname := strings.TrimSuffix(rest, "/settings/GENERAL")
			acc := b.accounts[uname]
			if acc == nil || callerName != uname {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			var body struct {
				GeneralSetting GeneralSettingFields `json:"generalSetting"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.GeneralSetting.Locale != "" {
				acc.Locale = body.GeneralSetting.Locale
			}
			if body.GeneralSetting.Theme != "" {
				acc.Theme = body.GeneralSetting.Theme
			}
			_, _ = w.Write([]byte(`{}`))
			return
		}

		acc := b.accounts[rest]
		if acc == nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if r.Method == http.MethodGet {
			_ = json.NewEncoder(w).Encode(MemosUser{
				Name:        "users/" + acc.Username,
				Username:    acc.Username,
				Role:        acc.Role,
				Email:       acc.Email,
				DisplayName: acc.DisplayName,
				AvatarURL:   acc.AvatarURL,
			})
			return
		}
		if r.Method == http.MethodPatch {
			if caller.Role != "ADMIN" && caller.Role != "HOST" {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			var patch UpdateUserFields
			_ = json.NewDecoder(r.Body).Decode(&patch)
			if patch.Role != nil {
				acc.Role = *patch.Role
			}
			if patch.DisplayName != nil {
				acc.DisplayName = *patch.DisplayName
			}
			if patch.Email != nil {
				acc.Email = *patch.Email
			}
			if patch.AvatarURL != nil {
				acc.AvatarURL = *patch.AvatarURL
			}
			if patch.Password != nil {
				acc.Password = *patch.Password
			}
			_ = json.NewEncoder(w).Encode(MemosUser{
				Name:        "users/" + acc.Username,
				Username:    acc.Username,
				Role:        acc.Role,
				Email:       acc.Email,
				DisplayName: acc.DisplayName,
				AvatarURL:   acc.AvatarURL,
			})
		}
	})
	return mux
}

func TestUserManagerSeedProvisionReconcileAndPasswordReset(t *testing.T) {
	backend := newMockMemosBackend()
	srv := httptest.NewServer(backend.handler())
	defer srv.Close()

	cfg := Config{
		MemosUpstream:  srv.URL,
		AdminUserIDs:   []int{1},
		InternalSecret: "test-secret-key-1234",
		UsernamePrefix: "dootask-",
		RequestTimeout: 5000,
	}
	memos := NewMemosClient(srv.URL, 5000, NewLogger("silent", nil))
	um := NewUserManager(memos, cfg, NewLogger("silent", nil))
	ctx := context.Background()

	// 1. Seed fresh instance: creates service admin (first user -> ADMIN) and configured admin dootask-1 (promoted to ADMIN).
	if err := um.SeedAdmins(ctx); err != nil {
		t.Fatalf("SeedAdmins failed: %v", err)
	}
	if backend.accounts["dootask-admin"] == nil || backend.accounts["dootask-admin"].Role != "ADMIN" {
		t.Fatalf("service admin not properly seeded: %+v", backend.accounts["dootask-admin"])
	}
	if backend.accounts["dootask-1"] == nil || backend.accounts["dootask-1"].Role != "ADMIN" {
		t.Fatalf("dootask-1 not promoted to ADMIN: %+v", backend.accounts["dootask-1"])
	}

	// 2. Auto-provision regular user + apply preferences + avatar.
	res, err := um.EnsureSignedIn(ctx, DooTaskUser{
		UserID:   2,
		Email:    "u2@example.com",
		Nickname: "User Two",
	})
	if err != nil || res.User.Role != "USER" {
		t.Fatalf("EnsureSignedIn(user 2) failed: res=%+v err=%v", res, err)
	}
	if err := um.ApplyPreferences(ctx, "dootask-2", res.AccessToken, "dark", "zh"); err != nil {
		t.Fatalf("ApplyPreferences failed: %v", err)
	}
	if backend.accounts["dootask-2"].Theme != "default-dark" || backend.accounts["dootask-2"].Locale != "zh-Hans" {
		t.Fatalf("preferences not applied: %+v", backend.accounts["dootask-2"])
	}
	if err := um.SetAvatar(ctx, "dootask-2", "data:image/png;base64,AA=="); err != nil {
		t.Fatalf("SetAvatar failed: %v", err)
	}
	if backend.accounts["dootask-2"].AvatarURL != "data:image/png;base64,AA==" {
		t.Fatalf("avatar not set: %+v", backend.accounts["dootask-2"])
	}

	// 3. Password drift recovery: simulate out-of-band password change on dootask-2.
	backend.mu.Lock()
	backend.accounts["dootask-2"].Password = "out-of-band-pw"
	backend.mu.Unlock()

	res, err = um.EnsureSignedIn(ctx, DooTaskUser{
		UserID:   2,
		Email:    "u2-new@example.com",
		Nickname: "User Two Updated",
	})
	if err != nil || res == nil {
		t.Fatalf("password reset recovery failed: %v", err)
	}
	if backend.accounts["dootask-2"].DisplayName != "User Two Updated" || backend.accounts["dootask-2"].Email != "u2-new@example.com" {
		t.Fatalf("profile reconcile failed: %+v", backend.accounts["dootask-2"])
	}

	// 4. Role demotion: mark dootask-2 as ADMIN manually; signing in again should demote back to USER.
	backend.mu.Lock()
	backend.accounts["dootask-2"].Role = "ADMIN"
	backend.mu.Unlock()
	if _, err := um.EnsureSignedIn(ctx, DooTaskUser{UserID: 2, Email: "u2-new@example.com", Nickname: "User Two Updated"}); err != nil {
		t.Fatalf("reconcile demotion failed: %v", err)
	}
	if backend.accounts["dootask-2"].Role != "USER" {
		t.Fatalf("expected demotion to USER, got %s", backend.accounts["dootask-2"].Role)
	}

	// 5. HOST role must never be demoted.
	backend.mu.Lock()
	backend.accounts["dootask-2"].Role = "HOST"
	backend.mu.Unlock()
	if _, err := um.EnsureSignedIn(ctx, DooTaskUser{UserID: 2, Email: "u2-new@example.com", Nickname: "User Two Updated"}); err != nil {
		t.Fatalf("HOST reconcile failed: %v", err)
	}
	if backend.accounts["dootask-2"].Role != "HOST" {
		t.Fatalf("HOST should never be demoted, got %s", backend.accounts["dootask-2"].Role)
	}
}

func TestUserManagerIsAdminFallbackAndMapPreferences(t *testing.T) {
	um := NewUserManager(nil, Config{AdminUserIDs: nil}, nil)
	if !um.IsAdmin(DooTaskUser{UserID: 5, IsSystemAdmin: true}) {
		t.Fatal("expected system admin when AdminUserIDs is empty")
	}
	if um.IsAdmin(DooTaskUser{UserID: 5, IsSystemAdmin: false}) {
		t.Fatal("expected non-admin when IsSystemAdmin is false")
	}

	umExplicit := NewUserManager(nil, Config{AdminUserIDs: []int{10}}, nil)
	if umExplicit.IsAdmin(DooTaskUser{UserID: 5, IsSystemAdmin: true}) {
		t.Fatal("explicit AdminUserIDs should override IsSystemAdmin")
	}
	if !umExplicit.IsAdmin(DooTaskUser{UserID: 10, IsSystemAdmin: false}) {
		t.Fatal("user in AdminUserIDs should be admin")
	}

	p1 := um.MapPreferences("DARK", "ZH-CHT")
	if p1.Theme != "default-dark" || p1.Locale != "zh-Hant" || p1.BG != "#1d1f23" {
		t.Fatalf("unexpected dark/zh-cht prefs: %+v", p1)
	}
	p2 := um.MapPreferences("unknown", "unknown")
	if p2.Theme != "" || p2.Locale != "" || p2.BG != "#faf9f5" {
		t.Fatalf("unexpected unknown prefs: %+v", p2)
	}
}

func TestUserManagerSeedAdminsPreExistingInstance(t *testing.T) {
	backend := newMockMemosBackend()
	cfg := Config{
		AdminUserIDs:   []int{9},
		InternalSecret: "preexisting-secret-key",
		UsernamePrefix: "dootask-",
		RequestTimeout: 5000,
	}
	// Simulate pre-existing instance where dootask-9 is already HOST, and service admin does not yet exist.
	backend.accounts["dootask-9"] = &mockMemosAccount{
		Username: "dootask-9",
		Password: DerivePassword(9, cfg.InternalSecret),
		Role:     "HOST",
	}
	srv := httptest.NewServer(backend.handler())
	defer srv.Close()
	cfg.MemosUpstream = srv.URL

	um := NewUserManager(NewMemosClient(srv.URL, 5000, nil), cfg, nil)
	if err := um.SeedAdmins(context.Background()); err != nil {
		t.Fatalf("SeedAdmins on pre-existing instance failed: %v", err)
	}
	if backend.accounts["dootask-admin"] == nil || backend.accounts["dootask-admin"].Role != "ADMIN" {
		t.Fatalf("service admin should be bootstrapped & promoted via fallback admin: %+v", backend.accounts["dootask-admin"])
	}
}

func TestUserManagerSeedAdminsUnreachableReturnsError(t *testing.T) {
	// Closed server guarantees connection refused.
	srv := httptest.NewServer(http.NotFoundHandler())
	srv.Close()

	cfg := Config{MemosUpstream: srv.URL, InternalSecret: "secret-12345678", UsernamePrefix: "dootask-", RequestTimeout: 1000}
	um := NewUserManager(NewMemosClient(srv.URL, 1000, nil), cfg, nil)
	if err := um.SeedAdmins(context.Background()); err == nil {
		t.Fatal("expected error when memos is unreachable")
	}
}
