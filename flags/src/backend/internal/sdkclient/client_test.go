package sdkclient

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"dootask-flags/internal/eval"
)

// Blocking case 4: Offline > 5 minutes hard expiry safely returns flag default value,
// and ETag / 304 Not Modified keeps cache fresh without transferring body.
func TestClientETag304AndHardExpiryFallback(t *testing.T) {
	now := time.Date(2026, 12, 29, 10, 0, 0, 0, time.UTC)
	etag := `"v1-abcdef"`

	snap := eval.EnvironmentSnapshot{
		EnvKey:      "prod",
		Version:     1,
		GeneratedAt: now.Format(time.RFC3339),
		Flags: map[string]eval.FlagConfig{
			"checkout_new_ui": {
				Key:            "checkout_new_ui",
				Type:           "boolean",
				Enabled:        true,
				DefaultVariant: "false",
				OffVariant:     "false",
				Variants:       []eval.Variant{{Key: "true", Value: true}, {Key: "false", Value: false}},
				Rules: []eval.Rule{
					{ID: "r1", Name: "All on", Enabled: true, ServeVariant: "true"},
				},
				Revision: 1,
				Status:   "active",
			},
		},
	}

	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("Authorization") != "Bearer flg_test_token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Header.Get("If-None-Match") == etag {
			w.Header().Set("ETag", etag)
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", etag)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(snap)
	}))
	defer server.Close()

	client := New(Config{
		Endpoint:   server.URL,
		Token:      "flg_test_token",
		HardExpiry: 5 * time.Minute,
		NowFn:      func() time.Time { return now },
	})

	// 1. Initial pull (200 OK)
	notMod, err := client.Refresh(context.Background())
	if err != nil || notMod {
		t.Fatalf("initial refresh: notMod=%v err=%v", notMod, err)
	}
	val, reason := client.EvaluateBool("checkout_new_ui", eval.SubjectContext{SubjectKey: "u1"}, false)
	if !val || reason != "rule_match" {
		t.Fatalf("expected true/rule_match, got %v/%s", val, reason)
	}

	// 2. Advance 2 minutes and refresh -> 304 Not Modified renews freshness
	now = now.Add(2 * time.Minute)
	notMod, err = client.Refresh(context.Background())
	if err != nil || !notMod {
		t.Fatalf("304 refresh: notMod=%v err=%v", notMod, err)
	}

	// 3. Advance 4 minutes (within 5 min hard expiry since last 304) -> still serves last-known-good
	now = now.Add(4 * time.Minute)
	val, reason = client.EvaluateBool("checkout_new_ui", eval.SubjectContext{SubjectKey: "u1"}, false)
	if !val || reason != "rule_match" {
		t.Fatalf("within 5m window expected true/rule_match, got %v/%s", val, reason)
	}

	// 4. Simulate offline: advance 2 more minutes (total 6 min > 5 min hard expiry) -> MUST safely return default (false)
	now = now.Add(2 * time.Minute)
	val, reason = client.EvaluateBool("checkout_new_ui", eval.SubjectContext{SubjectKey: "u1"}, false)
	if val != false || reason != "offline_hard_expired" {
		t.Fatalf("past hard expiry expected false/offline_hard_expired, got %v/%s", val, reason)
	}
	if calls != 2 {
		t.Fatalf("expected 2 HTTP calls (200 + 304), got %d", calls)
	}
}
