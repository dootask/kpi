package proxy

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestMemosClientOperations(t *testing.T) {
	var lastUpdateMask string
	var lastUpdateBody map[string]any
	var lastSettingPath string
	var lastSettingMask string
	var lastAcceptEncoding string

	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/instance/profile", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"version":"0.29.0","admin":null}`))
	})
	mux.HandleFunc("/api/v1/auth/signin", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			PasswordCredentials struct {
				Username string `json:"username"`
				Password string `json:"password"`
			} `json:"passwordCredentials"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		switch body.PasswordCredentials.Username {
		case "grpc-user":
			w.Header().Add("Grpc-Metadata-Set-Cookie", "other=1; Path=/")
			w.Header().Add("Grpc-Metadata-Set-Cookie", "memos_refresh=rt-grpc-123; Path=/; HttpOnly")
			_, _ = w.Write([]byte(`{"user":{"name":"users/grpc-user","username":"grpc-user","role":"USER"},"accessToken":"at-1","accessTokenExpiresAt":"2026-12-31T00:00:00Z"}`))
		case "cookie-user":
			w.Header().Add("Set-Cookie", "memos_refresh=rt-std-456; Path=/; HttpOnly")
			_, _ = w.Write([]byte(`{"user":{"name":"users/cookie-user","username":"cookie-user","role":"ADMIN"},"accessToken":"at-2","accessTokenExpiresAt":"2026-12-31T00:00:00Z"}`))
		default:
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"message":"invalid credentials"}`))
		}
	})
	mux.HandleFunc("/api/v1/users", func(w http.ResponseWriter, r *http.Request) {
		var in CreateUserInput
		_ = json.NewDecoder(r.Body).Decode(&in)
		switch in.Username {
		case "exists":
			w.WriteHeader(http.StatusConflict)
			_, _ = w.Write([]byte(`{"message":"username already exists"}`))
		default:
			_, _ = w.Write([]byte(`{"name":"users/` + in.Username + `","username":"` + in.Username + `","role":"USER"}`))
		}
	})
	mux.HandleFunc("/api/v1/users/dootask-7", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer adm-tok" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.Method {
		case http.MethodGet:
			_, _ = w.Write([]byte(`{"name":"users/dootask-7","username":"dootask-7","role":"USER"}`))
		case http.MethodPatch:
			lastUpdateMask = r.URL.Query().Get("updateMask")
			_ = json.NewDecoder(r.Body).Decode(&lastUpdateBody)
			_, _ = w.Write([]byte(`{"name":"users/dootask-7","username":"dootask-7","role":"ADMIN"}`))
		}
	})
	mux.HandleFunc("/api/v1/users/dootask-7/settings/GENERAL", func(w http.ResponseWriter, r *http.Request) {
		lastSettingPath = r.URL.Path
		lastSettingMask = r.URL.Query().Get("updateMask")
		if r.Header.Get("Authorization") != "Bearer usr-tok" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = w.Write([]byte(`{}`))
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		lastAcceptEncoding = r.Header.Get("Accept-Encoding")
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte(`<html><head></head><body><div id="root"></div></body></html>`))
	})

	srv := httptest.NewServer(mux)
	defer srv.Close()

	c := NewMemosClient(srv.URL, 5000, NewLogger("silent", nil))
	ctx := context.Background()

	prof, err := c.GetInstanceProfile(ctx)
	if err != nil || prof.Version != "0.29.0" || prof.HasAdmin() {
		t.Fatalf("unexpected profile: %+v err=%v", prof, err)
	}

	r1, err := c.SignIn(ctx, "grpc-user", "pw")
	if err != nil || r1 == nil || r1.RefreshToken != "rt-grpc-123" || r1.AccessToken != "at-1" {
		t.Fatalf("unexpected grpc signin: %+v err=%v", r1, err)
	}
	r2, err := c.SignIn(ctx, "cookie-user", "pw")
	if err != nil || r2 == nil || r2.RefreshToken != "rt-std-456" {
		t.Fatalf("unexpected set-cookie signin: %+v err=%v", r2, err)
	}
	r3, err := c.SignIn(ctx, "bad", "pw")
	if err != nil || r3 != nil {
		t.Fatalf("expected nil signin for bad creds, got %+v err=%v", r3, err)
	}

	created, err := c.CreateUser(ctx, CreateUserInput{Username: "newu", Password: "pw"})
	if err != nil || created == nil || created.Username != "newu" {
		t.Fatalf("createUser failed: %+v err=%v", created, err)
	}
	dup, err := c.CreateUser(ctx, CreateUserInput{Username: "exists", Password: "pw"})
	if err != nil || dup != nil {
		t.Fatalf("expected nil on conflict, got %+v err=%v", dup, err)
	}

	gotUser, err := c.GetUser(ctx, "dootask-7", "adm-tok")
	if err != nil || gotUser == nil || gotUser.Username != "dootask-7" {
		t.Fatalf("getUser failed: %+v err=%v", gotUser, err)
	}

	role := "ADMIN"
	dn := "Alice"
	av := "data:image/png;base64,AA=="
	ok, err := c.UpdateUser(ctx, "dootask-7", UpdateUserFields{
		Role:        &role,
		DisplayName: &dn,
		AvatarURL:   &av,
	}, "adm-tok")
	if err != nil || !ok {
		t.Fatalf("updateUser failed: ok=%v err=%v", ok, err)
	}
	if lastUpdateMask != "role,display_name,avatar_url" {
		t.Fatalf("expected snake_case updateMask, got %q", lastUpdateMask)
	}
	if lastUpdateBody["displayName"] != "Alice" || lastUpdateBody["avatarUrl"] != av {
		t.Fatalf("expected camelCase JSON body, got %+v", lastUpdateBody)
	}

	ok, err = c.UpdateGeneralSetting(ctx, "dootask-7", GeneralSettingFields{Locale: "zh-Hans", Theme: "default-dark"}, "usr-tok")
	if err != nil || !ok {
		t.Fatalf("updateGeneralSetting failed: ok=%v err=%v", ok, err)
	}
	if lastSettingPath != "/api/v1/users/dootask-7/settings/GENERAL" || lastSettingMask != "locale,theme" {
		t.Fatalf("unexpected general setting request: path=%q mask=%q", lastSettingPath, lastSettingMask)
	}

	html := c.FetchIndexHTML(ctx)
	if html == "" || lastAcceptEncoding != "identity" {
		t.Fatalf("fetchIndexHTML mismatch: html=%q acceptEncoding=%q", html, lastAcceptEncoding)
	}
}
