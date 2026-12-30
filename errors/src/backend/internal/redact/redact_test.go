package redact

import (
	"strings"
	"testing"

	"github.com/dootask/errors/internal/model"
)

func TestSanitizeEventStripsAllSecrets(t *testing.T) {
	secret := "secret-xyz-9988"
	jwt := "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"
	in := model.IncomingEventPayload{
		EventID:     "evt-redact-1",
		Environment: "production",
		Release:     "v1.4.0",
		ErrorType:   "AuthFailure",
		ErrorCode:   "ERR_AUTH_401",
		Message:     "Failed request https://api.example.com/v1/orders?token=" + secret + "&foo=bar with Authorization: Bearer " + secret + " and jwt=" + jwt + " password=" + secret,
		UserID:      "alice@example.com",
		Frames: []model.IncomingFrame{
			{
				Filename:    "https://cdn.example.com/app.js?api_key=" + secret,
				Function:    "submitOrder",
				Line:        12,
				Column:      4,
				ContextLine: "headers['Authorization'] = 'Bearer " + secret + "'",
			},
		},
		Tags: map[string]any{
			"service":       "order-api",
			"authorization": "Bearer " + secret,
			"cookie":        "sid=" + secret,
		},
		Context: map[string]any{
			"url_path":    "https://shop.example.com/checkout?token=" + secret,
			"http_method": "POST",
			"status_code": 401.0,
			"body":        "{\"password\":\"" + secret + "\"}",
			"cookies":     "session=" + secret,
		},
		Headers: map[string]any{
			"Authorization":       "Bearer " + secret,
			"Proxy-Authorization": "Basic " + secret,
			"X-API-Key":           secret,
			"Cookie":              "sid=" + secret,
			"Set-Cookie":          "sid=" + secret,
		},
		Cookies: "sid=" + secret,
		Body:    map[string]any{"password": secret, "card": "4111-1111"},
		Query:   "token=" + secret,
	}

	san := SanitizeEvent("proj-1", in)

	for _, needle := range []string{secret, jwt, "alice@example.com", "4111-1111"} {
		if strings.Contains(san.Message, needle) {
			t.Fatalf("message leaked %q: %s", needle, san.Message)
		}
		if strings.Contains(san.RawRedactedJSON, needle) {
			t.Fatalf("RawRedactedJSON leaked %q: %s", needle, san.RawRedactedJSON)
		}
		if strings.Contains(san.SafeContext.URLPath, needle) {
			t.Fatalf("URLPath leaked %q: %s", needle, san.SafeContext.URLPath)
		}
		for _, f := range san.Frames {
			if strings.Contains(f.Filename, needle) || strings.Contains(f.ContextLine, needle) {
				t.Fatalf("frame leaked %q: %+v", needle, f)
			}
		}
	}

	if _, exists := san.SafeTags["authorization"]; exists {
		t.Fatalf("non-allowlisted tag 'authorization' should be dropped")
	}
	if san.SafeTags["service"] != "order-api" {
		t.Fatalf("allowlisted tag 'service' lost: %+v", san.SafeTags)
	}
	if san.SafeContext.URLPath != "https://shop.example.com/checkout" {
		t.Fatalf("expected query-stripped url_path, got %q", san.SafeContext.URLPath)
	}
	if !strings.HasPrefix(san.UserHash, "u_") {
		t.Fatalf("expected anonymized user hash, got %q", san.UserHash)
	}
}
