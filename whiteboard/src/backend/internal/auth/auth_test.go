package auth

import (
	"context"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/dootask/whiteboard/internal/config"
	"github.com/dootask/whiteboard/internal/model"
)

func TestNormalizeAvatarURL(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"", ""},
		{"uploads/picture/a.png", "/uploads/picture/a.png"},
		{"/uploads/picture/a.png", "/uploads/picture/a.png"},
		{"http://nginx/uploads/picture/a.png", "/uploads/picture/a.png"},
		{"http://service/uploads/a.png?v=1", "/uploads/a.png?v=1"},
		{"https://cdn.example.com/avatar.jpg", "https://cdn.example.com/avatar.jpg"},
		{"//cdn.example.com/avatar.jpg", "//cdn.example.com/avatar.jpg"},
	}
	for _, tc := range cases {
		got := NormalizeAvatarURL(tc.in)
		if got != tc.want {
			t.Errorf("NormalizeAvatarURL(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestAuthenticatorRejectsXUserIDAndCachesToken(t *testing.T) {
	var calls atomic.Int32
	cfg := &config.Config{AdminUserIDs: []int64{42}}
	a := NewAuthenticator(cfg, func(_ context.Context, token string) (*model.User, error) {
		calls.Add(1)
		if token != "dta_valid_token" {
			return nil, nil
		}
		return &model.User{
			ID:       42,
			Nickname: "Alice",
			Avatar:   "uploads/avatars/42.png",
		}, nil
	})

	// Request with x-user-id but no Authorization must fail
	reqNoAuth := httptest.NewRequest("GET", "/api/me", nil)
	reqNoAuth.Header.Set("x-user-id", "42")
	if u, err := a.ResolveRequest(reqNoAuth); err == nil || u != nil {
		t.Fatalf("expected error when Authorization header is absent, got user=%+v", u)
	}

	// Valid Bearer token resolves user, normalizes avatar, grants admin, and caches for 60s
	req1 := httptest.NewRequest("GET", "/api/me", nil)
	req1.Header.Set("Authorization", "Bearer dta_valid_token")
	u1, err := a.ResolveRequest(req1)
	if err != nil || u1 == nil {
		t.Fatalf("expected valid user, got err=%v", err)
	}
	if u1.ID != 42 || u1.Avatar != "/uploads/avatars/42.png" || !u1.IsAdmin {
		t.Fatalf("unexpected user: %+v", u1)
	}

	req2 := httptest.NewRequest("GET", "/api/me", nil)
	req2.Header.Set("Authorization", "Bearer dta_valid_token")
	u2, err := a.ResolveRequest(req2)
	if err != nil || u2 == nil || u2.ID != 42 {
		t.Fatalf("expected cached user, got err=%v u=%+v", err, u2)
	}
	if calls.Load() != 1 {
		t.Fatalf("expected verifier to be called once due to 60s cache, got %d", calls.Load())
	}
}
