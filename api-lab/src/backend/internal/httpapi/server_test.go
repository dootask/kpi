package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"dootask-api-lab/internal/auth"
	"dootask-api-lab/internal/importer"
	"dootask-api-lab/internal/store"
)

func setupTestServer(t *testing.T) (*Server, *store.Store) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	if err := st.SeedIfEmpty(false); err != nil {
		t.Fatalf("seed store: %v", err)
	}
	authenticator := auth.NewAuthenticator("", "", "", true)
	return NewServer(st, authenticator, "", "0.1.0-test"), st
}

func doReq(t *testing.T, srv http.Handler, method, path string, body any, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		switch v := body.(type) {
		case string:
			buf.WriteString(v)
		default:
			if err := json.NewEncoder(&buf).Encode(v); err != nil {
				t.Fatalf("encode body: %v", err)
			}
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func assertNoSecretInDB(t *testing.T, st *store.Store, secretMarker string) {
	t.Helper()
	db := st.DB()
	rows, err := db.Query(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)
	if err != nil {
		t.Fatalf("list tables: %v", err)
	}
	defer rows.Close()

	var tables []string
	for rows.Next() {
		var name string
		_ = rows.Scan(&name)
		tables = append(tables, name)
	}

	for _, tbl := range tables {
		qRows, err := db.Query("SELECT * FROM " + tbl)
		if err != nil {
			t.Fatalf("scan table %s: %v", tbl, err)
		}
		cols, _ := qRows.Columns()
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		for qRows.Next() {
			_ = qRows.Scan(ptrs...)
			for idx, v := range vals {
				var str string
				switch x := v.(type) {
				case string:
					str = x
				case []byte:
					str = string(x)
				}
				if strings.Contains(str, secretMarker) {
					qRows.Close()
					t.Fatalf("SECURITY VIOLATION: secret marker %q leaked in SQLite table %s column %s (value=%q)", secretMarker, tbl, cols[idx], str)
				}
			}
		}
		qRows.Close()
	}
}

func TestZeroSecretPersistenceAcrossSQLiteExportHistoryAudit(t *testing.T) {
	srv, st := setupTestServer(t)
	const secretToken = "SUPER_SECRET_PLACEHOLDER_99887766"

	// 1. Attempt to save a request containing Authorization header, X-API-Key, query token, and JSON password/secret
	rec := doReq(t, srv, http.MethodPost, "/api/requests", map[string]any{
		"collectionId": "col_order_demo",
		"name":         "Secret Redaction Test",
		"method":       "POST",
		"path":         "/orders/secret-check",
		"query": []map[string]any{
			{"key": "api_key", "value": secretToken, "enabled": true},
		},
		"headers": []map[string]any{
			{"key": "Authorization", "value": "Bearer " + secretToken, "enabled": true},
			{"key": "X-API-Key", "value": secretToken, "enabled": true},
			{"key": "Cookie", "value": "sid=" + secretToken, "enabled": true},
		},
		"bodyType":    "json",
		"bodyContent": `{"password":"` + secretToken + `","token":"` + secretToken + `","safeField":"keep-me"}`,
		"authType":    "bearer",
		"authConfig":  map[string]string{"headerName": "Authorization", "prefix": "Bearer", "secret": secretToken},
		"summary":     "Bearer " + secretToken,
	}, nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createdResp struct {
		Request        store.APIRequest `json:"request"`
		RedactedFields []string         `json:"redactedFields"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createdResp)
	if len(createdResp.RedactedFields) == 0 {
		t.Fatalf("expected redactedFields to report scrubbed secrets")
	}

	// 2. Attempt to save an example containing the secret marker
	recEx := doReq(t, srv, http.MethodPost, "/api/requests/"+createdResp.Request.ID+"/examples", map[string]any{
		"name":       "Leaked Example Attempt",
		"statusCode": 200,
		"headers":    []map[string]any{{"key": "Set-Cookie", "value": "auth=" + secretToken, "enabled": true}},
		"body":       `{"access_token":"` + secretToken + `","orderId":"ORD-1"}`,
	}, nil)
	if recEx.Code != http.StatusCreated {
		t.Fatalf("expected 201 example, got %d: %s", recEx.Code, recEx.Body.String())
	}

	// 3. Attempt to store a secret in env_schemas
	recEnv := doReq(t, srv, http.MethodPost, "/api/environments", map[string]any{
		"envKey":  "custom",
		"name":    "Secret Scrub Env",
		"baseUrl": "https://api-test.orders.example.internal",
		"variables": []map[string]any{
			{"key": "api_token", "publicValue": secretToken, "isSecret": true},
			{"key": "client_secret", "publicValue": secretToken, "isSecret": false},
		},
	}, nil)
	if recEnv.Code != http.StatusOK {
		t.Fatalf("expected 200 env, got %d: %s", recEnv.Code, recEnv.Body.String())
	}

	// 4. Attempt to record history with query secret or bearer text
	recHis := doReq(t, srv, http.MethodPost, "/api/history", map[string]any{
		"method":          "POST",
		"pathTemplate":    "/orders/secret-check?token=" + secretToken,
		"executionMode":   "browser_direct",
		"statusCode":      200,
		"outcome":         "success",
		"durationMs":      45,
		"redactedSummary": "Bearer " + secretToken,
	}, nil)
	if recHis.Code != http.StatusCreated {
		t.Fatalf("expected 201 history, got %d: %s", recHis.Code, recHis.Body.String())
	}

	// 5. Export collection, list history, list audit: NONE may contain secretToken
	for _, ep := range []string{"/api/collections/col_order_demo/export", "/api/history", "/api/audit", "/api/environments"} {
		r := doReq(t, srv, http.MethodGet, ep, nil, nil)
		if r.Code != http.StatusOK {
			t.Fatalf("GET %s failed: %d", ep, r.Code)
		}
		if strings.Contains(r.Body.String(), secretToken) {
			t.Fatalf("SECURITY VIOLATION: secret marker leaked in response of %s", ep)
		}
	}

	// 6. Inspect EVERY row of EVERY table in SQLite
	assertNoSecretInDB(t, st, secretToken)
}

func TestForwarderWhitelistSSRFAndZeroPersistence(t *testing.T) {
	srv, st := setupTestServer(t)
	const liveAuthSecret = "LIVE_FORWARD_BEARER_TOKEN_XYZ789"

	// Spin up an upstream test server: /ok returns echoed status, /redirect returns 302
	var receivedAuthHeader string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedAuthHeader = r.Header.Get("Authorization")
		if r.URL.Path == "/redirect" {
			http.Redirect(w, r, "http://169.254.169.254/latest/meta-data/", http.StatusFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true,"path":"` + r.URL.Path + `"}`))
	}))
	defer upstream.Close()

	// 1. Default seeded env_dev has server_forward_enabled == false -> MUST return 403
	recDisabled := doReq(t, srv, http.MethodPost, "/api/forward", map[string]any{
		"envId":  "env_dev",
		"method": "GET",
		"path":   "/orders/summary",
	}, nil)
	if recDisabled.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when server_forward_enabled is false, got %d: %s", recDisabled.Code, recDisabled.Body.String())
	}

	// 2. Non-existent / arbitrary envId -> MUST return 403
	recUnknown := doReq(t, srv, http.MethodPost, "/api/forward", map[string]any{
		"envId":         "env_unregistered",
		"targetBaseUrl": upstream.URL,
		"method":        "GET",
		"path":          "/ok",
	}, nil)
	if recUnknown.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unregistered envId, got %d: %s", recUnknown.Code, recUnknown.Body.String())
	}

	// 3. Reject registering AWS metadata endpoint even by admin
	recMeta := doReq(t, srv, http.MethodPost, "/api/environments", map[string]any{
		"envKey":               "custom",
		"name":                 "Evil Metadata",
		"baseUrl":              "http://169.254.169.254",
		"serverForwardEnabled": true,
	}, nil)
	if recMeta.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 rejecting metadata baseUrl, got %d: %s", recMeta.Code, recMeta.Body.String())
	}

	// 4. Non-admin member MUST NOT be able to enable serverForwardEnabled
	recNonAdmin := doReq(t, srv, http.MethodPost, "/api/environments", map[string]any{
		"envKey":               "custom",
		"name":                 "Member Attempt",
		"baseUrl":              upstream.URL,
		"serverForwardEnabled": true,
	}, map[string]string{"X-Dev-Role": "member"})
	if recNonAdmin.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin modifying env whitelist, got %d", recNonAdmin.Code)
	}

	// 5. Admin registers upstream.URL with serverForwardEnabled = true
	recCreate := doReq(t, srv, http.MethodPost, "/api/environments", map[string]any{
		"envKey":               "custom",
		"name":                 "Whitelisted Local Upstream",
		"baseUrl":              upstream.URL,
		"serverForwardEnabled": true,
		"forwardTimeoutMs":     5000,
	}, nil)
	if recCreate.Code != http.StatusOK {
		t.Fatalf("admin create whitelisted env failed: %d %s", recCreate.Code, recCreate.Body.String())
	}
	var envResp struct {
		Environment store.EnvSchema `json:"environment"`
	}
	_ = json.Unmarshal(recCreate.Body.Bytes(), &envResp)
	envID := envResp.Environment.ID

	// 6. Attempt arbitrary URL / @ userinfo / mismatched targetBaseUrl / traversal -> 403 or 422
	badPayloads := []map[string]any{
		{"envId": envID, "method": "GET", "path": "http://evil.example/steal"},
		{"envId": envID, "method": "GET", "path": "@evil.example/steal"},
		{"envId": envID, "targetBaseUrl": "https://other.example.com", "method": "GET", "path": "/ok"},
		{"envId": envID, "method": "GET", "path": "/../../etc/passwd"},
	}
	for i, p := range badPayloads {
		r := doReq(t, srv, http.MethodPost, "/api/forward", p, nil)
		if r.Code != http.StatusForbidden && r.Code != http.StatusUnprocessableEntity {
			t.Fatalf("case %d: expected 403/422 for tampered target, got %d: %s", i, r.Code, r.Body.String())
		}
	}

	// 7. Upstream 3xx redirect MUST be blocked (403 redirect_forbidden)
	recRedir := doReq(t, srv, http.MethodPost, "/api/forward", map[string]any{
		"envId":  envID,
		"method": "GET",
		"path":   "/redirect",
	}, nil)
	if recRedir.Code != http.StatusForbidden {
		t.Fatalf("expected 403 blocking 3xx redirect, got %d: %s", recRedir.Code, recRedir.Body.String())
	}

	// 8. Valid whitelisted forward passes Authorization header in memory to upstream and persists ZERO secret in SQLite
	recOK := doReq(t, srv, http.MethodPost, "/api/forward", map[string]any{
		"envId":  envID,
		"method": "GET",
		"path":   "/orders/ok",
		"headers": []map[string]any{
			{"key": "Authorization", "value": "Bearer " + liveAuthSecret, "enabled": true},
		},
	}, nil)
	if recOK.Code != http.StatusOK {
		t.Fatalf("expected 200 valid whitelisted forward, got %d: %s", recOK.Code, recOK.Body.String())
	}
	if receivedAuthHeader != "Bearer "+liveAuthSecret {
		t.Fatalf("expected upstream to receive in-memory Authorization header, got %q", receivedAuthHeader)
	}
	if strings.Contains(recOK.Body.String(), liveAuthSecret) {
		t.Fatalf("forward response must not echo auth secret")
	}

	// Verify ZERO residue of liveAuthSecret anywhere in SQLite
	assertNoSecretInDB(t, st, liveAuthSecret)
}

func TestMockStaticPriorityPausedAndExpired(t *testing.T) {
	srv, _ := setupTestServer(t)

	// 1. Seeded routes: /mock/order-demo/orders/summary (exact_static) vs /mock/order-demo/orders/{id} (parameterized)
	recStatic := doReq(t, srv, http.MethodGet, "/mock/order-demo/orders/summary", nil, nil)
	if recStatic.Code != http.StatusOK {
		t.Fatalf("expected 200 for static /orders/summary, got %d: %s", recStatic.Code, recStatic.Body.String())
	}
	if got := recStatic.Header().Get("X-Mock-Match-Type"); got != "exact_static" {
		t.Fatalf("expected X-Mock-Match-Type=exact_static, got %q", got)
	}
	if !strings.Contains(recStatic.Body.String(), "exact_static:/orders/summary") {
		t.Fatalf("expected static summary payload, got %s", recStatic.Body.String())
	}

	// 2. Parameterized path /mock/order-demo/orders/ORD-999 hits /orders/{id}
	recParam := doReq(t, srv, http.MethodGet, "/mock/order-demo/orders/ORD-999", nil, nil)
	if recParam.Code != http.StatusOK {
		t.Fatalf("expected 200 for /orders/ORD-999, got %d", recParam.Code)
	}
	if got := recParam.Header().Get("X-Mock-Match-Type"); got != "parameterized" {
		t.Fatalf("expected X-Mock-Match-Type=parameterized, got %q", got)
	}

	// 3. Named scenario selection via X-Mock-Scenario: not-found -> returns 404 scenario
	recScen := doReq(t, srv, http.MethodGet, "/mock/order-demo/orders/ORD-404", nil, map[string]string{
		"X-Mock-Scenario": "not-found",
	})
	if recScen.Code != http.StatusNotFound || recScen.Header().Get("X-Mock-Scenario") != "not-found" {
		t.Fatalf("expected 404 not-found scenario, got %d scenario=%q", recScen.Code, recScen.Header().Get("X-Mock-Scenario"))
	}

	// 4. Pause /orders/summary -> MUST immediately return 410 Gone
	recPause := doReq(t, srv, http.MethodPost, "/api/mocks/mck_orders_summary/status", map[string]any{"status": "paused"}, nil)
	if recPause.Code != http.StatusOK {
		t.Fatalf("pause mock failed: %d", recPause.Code)
	}
	recAfterPause := doReq(t, srv, http.MethodGet, "/mock/order-demo/orders/summary", nil, nil)
	if recAfterPause.Code != http.StatusGone {
		t.Fatalf("expected 410 Gone immediately after pause, got %d: %s", recAfterPause.Code, recAfterPause.Body.String())
	}

	// 5. Create an expired Mock route (expiresAt in the past) -> MUST immediately return 410 Gone
	pastTime := time.Now().UTC().Add(-10 * time.Minute).Format(time.RFC3339)
	recExpCreate := doReq(t, srv, http.MethodPost, "/api/mocks", map[string]any{
		"namespace":    "order-demo",
		"name":         "Expired Route",
		"method":       "GET",
		"pathTemplate": "/orders/expired-check",
		"status":       "active",
		"expiresAt":    pastTime,
		"scenario": map[string]any{
			"name":        "Default",
			"scenarioKey": "default",
			"statusCode":  200,
			"contentType": "application/json",
			"body":        `{"should":"never-return"}`,
		},
	}, nil)
	if recExpCreate.Code != http.StatusCreated {
		t.Fatalf("create expired mock failed: %d %s", recExpCreate.Code, recExpCreate.Body.String())
	}
	recExpHit := doReq(t, srv, http.MethodGet, "/mock/order-demo/orders/expired-check", nil, nil)
	if recExpHit.Code != http.StatusGone {
		t.Fatalf("expected 410 Gone for expired mock route, got %d: %s", recExpHit.Code, recExpHit.Body.String())
	}
	if strings.Contains(recExpHit.Body.String(), "never-return") {
		t.Fatalf("expired mock route leaked scenario body")
	}

	// 6. Access key protection on Mock route
	recKeyMock := doReq(t, srv, http.MethodPost, "/api/mocks", map[string]any{
		"namespace":         "order-demo",
		"name":              "Key Protected Mock",
		"method":            "GET",
		"pathTemplate":      "/orders/protected",
		"status":            "active",
		"generateAccessKey": true,
		"scenario": map[string]any{
			"name":        "Default",
			"scenarioKey": "default",
			"statusCode":  200,
			"contentType": "application/json",
			"body":        `{"protected":true}`,
		},
	}, nil)
	if recKeyMock.Code != http.StatusCreated {
		t.Fatalf("create key mock failed: %d", recKeyMock.Code)
	}
	var keyResp struct {
		GeneratedAccessKey string `json:"generatedAccessKey"`
	}
	_ = json.Unmarshal(recKeyMock.Body.Bytes(), &keyResp)
	if keyResp.GeneratedAccessKey == "" {
		t.Fatalf("expected generatedAccessKey on creation")
	}
	if r := doReq(t, srv, http.MethodGet, "/mock/order-demo/orders/protected", nil, nil); r.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without X-Mock-Key, got %d", r.Code)
	}
	if r := doReq(t, srv, http.MethodGet, "/mock/order-demo/orders/protected", nil, map[string]string{"X-Mock-Key": keyResp.GeneratedAccessKey}); r.Code != http.StatusOK {
		t.Fatalf("expected 200 with valid X-Mock-Key, got %d", r.Code)
	}
}

func TestImporterOpenAPIRemoteRefAndPostmanScripts(t *testing.T) {
	srv, _ := setupTestServer(t)

	// 1. OpenAPI with remote $ref MUST be rejected (anti-SSRF)
	remoteRefSpec := `
openapi: "3.1.0"
info:
  title: Malicious Remote Ref
  version: "1.0.0"
paths:
  /evil:
    get:
      responses:
        "200":
          $ref: "http://169.254.169.254/latest/meta-data/"
`
	recRemote := doReq(t, srv, http.MethodPost, "/api/import/preview", map[string]any{
		"format":  "openapi",
		"content": remoteRefSpec,
	}, nil)
	if recRemote.Code != http.StatusUnprocessableEntity || !strings.Contains(recRemote.Body.String(), "remote_ref_forbidden") {
		t.Fatalf("expected 422 remote_ref_forbidden, got %d: %s", recRemote.Code, recRemote.Body.String())
	}

	// 2. Valid OpenAPI 3.1 YAML with local $ref + webhooks (unsupported 3.1 feature preserved) + conflict against /orders/summary
	validOAPI := `
openapi: "3.1.0"
info:
  title: Order Extended Spec
  version: "1.1.0"
webhooks:
  orderPaid:
    post:
      summary: Payment webhook
components:
  schemas:
    OrderSummary:
      type: object
      properties:
        count:
          type: ["integer", "null"]
          example: 42
paths:
  /orders/summary:
    get:
      summary: Updated Order Summary
      tags: [Queries]
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/OrderSummary"
  /orders/export:
    post:
      summary: Export Orders
      tags: [Export]
      responses:
        "202":
          description: Accepted
`
	recOAPI := doReq(t, srv, http.MethodPost, "/api/import/preview", map[string]any{
		"collectionId": "col_order_demo",
		"format":       "openapi",
		"content":      validOAPI,
	}, nil)
	if recOAPI.Code != http.StatusOK {
		t.Fatalf("expected 200 OpenAPI preview, got %d: %s", recOAPI.Code, recOAPI.Body.String())
	}
	var parsedOAPI importer.ParseResult
	_ = json.Unmarshal(recOAPI.Body.Bytes(), &parsedOAPI)
	if parsedOAPI.CreateCount != 1 || parsedOAPI.UpdateCount != 1 {
		t.Fatalf("expected 1 create & 1 update conflict, got create=%d update=%d", parsedOAPI.CreateCount, parsedOAPI.UpdateCount)
	}
	if len(parsedOAPI.UnsupportedItems) < 2 {
		t.Fatalf("expected OpenAPI 3.1 webhooks & type array in unsupportedItems, got %+v", parsedOAPI.UnsupportedItems)
	}

	// 3. Postman v2.1 with pre-request & test scripts -> MUST skip scripts and list them explicitly, and scrub secrets
	postmanDoc := `{
  "info": { "name": "Postman Order Suite", "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
  "event": [
    { "listen": "prerequest", "script": { "type": "text/javascript", "exec": ["pm.environment.set('x', '1');"] } }
  ],
  "item": [
    {
      "name": "Shipments",
      "item": [
        {
          "name": "List Shipments",
          "event": [
            { "listen": "test", "script": { "type": "text/javascript", "exec": ["pm.test('status 200', () => pm.response.to.have.status(200));", "console.log('never run');"] } }
          ],
          "request": {
            "method": "GET",
            "header": [
              { "key": "Authorization", "value": "Bearer POSTMAN_SECRET_999" }
            ],
            "url": {
              "raw": "{{baseUrl}}/shipments?status=open",
              "path": ["shipments"],
              "query": [{ "key": "status", "value": "open" }]
            }
          }
        }
      ]
    }
  ]
}`
	recPM := doReq(t, srv, http.MethodPost, "/api/import/preview", map[string]any{
		"format":  "postman",
		"content": postmanDoc,
	}, nil)
	if recPM.Code != http.StatusOK {
		t.Fatalf("expected 200 Postman preview, got %d: %s", recPM.Code, recPM.Body.String())
	}
	if strings.Contains(recPM.Body.String(), "POSTMAN_SECRET_999") {
		t.Fatalf("Postman preview leaked Authorization secret")
	}
	var parsedPM importer.ParseResult
	_ = json.Unmarshal(recPM.Body.Bytes(), &parsedPM)
	if len(parsedPM.SkippedScripts) != 2 {
		t.Fatalf("expected 2 skipped scripts (prerequest + test), got %d: %+v", len(parsedPM.SkippedScripts), parsedPM.SkippedScripts)
	}
	if len(parsedPM.Requests) != 1 || parsedPM.Requests[0].Path != "/shipments" {
		t.Fatalf("expected 1 parsed Postman request /shipments, got %+v", parsedPM.Requests)
	}
}

func TestNoNullSlicesInAPIResponses(t *testing.T) {
	srv, _ := setupTestServer(t)
	endpoints := []string{
		"/api/me",
		"/api/dashboard",
		"/api/collections",
		"/api/collections/col_order_demo",
		"/api/environments",
		"/api/mocks",
		"/api/mocks/coverage",
		"/api/history",
		"/api/audit",
		"/api/import/runs",
		"/api/unified-search",
		"/api/unified-search?term=orders",
	}
	for _, ep := range endpoints {
		r := doReq(t, srv, http.MethodGet, ep, nil, nil)
		if r.Code != http.StatusOK {
			t.Fatalf("GET %s failed: %d", ep, r.Code)
		}
		if strings.Contains(r.Body.String(), ":null") {
			t.Fatalf("GET %s returned null JSON field (must initialize slices to empty []): %s", ep, r.Body.String())
		}
	}
}

func TestUnifiedSearchAuthEmptyPaginationTagsAndVisibility(t *testing.T) {
	// 1. Unauthenticated request (allowDev=false, no token) MUST return 401
	strictStore, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open strict store: %v", err)
	}
	t.Cleanup(func() { _ = strictStore.Close() })
	strictSrv := NewServer(strictStore, auth.NewAuthenticator("", "", "", false), "", "0.1.0-test")
	recUnauth := doReq(t, strictSrv, http.MethodGet, "/api/unified-search?term=order", nil, nil)
	if recUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated unified-search, got %d: %s", recUnauth.Code, recUnauth.Body.String())
	}

	srv, st := setupTestServer(t)

	// 2. Empty term returns empty entries, isPaginated=false, cursor=""
	recEmpty := doReq(t, srv, http.MethodGet, "/api/unified-search?term=%20%20", nil, nil)
	if recEmpty.Code != http.StatusOK {
		t.Fatalf("expected 200 for empty term, got %d", recEmpty.Code)
	}
	var emptyResp store.UnifiedSearchResponse
	if err := json.Unmarshal(recEmpty.Body.Bytes(), &emptyResp); err != nil {
		t.Fatalf("unmarshal empty resp: %v", err)
	}
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated || emptyResp.Cursor != "" {
		t.Fatalf("expected empty unpaginated response, got %+v", emptyResp)
	}

	// 3. Matching seeded data via term= and fallback q= (case-insensitive) + tags <= 3 + valid tones + Accept-Language
	validTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}

	recZH := doReq(t, srv, http.MethodGet, "/api/unified-search?q=ORDERS&limit=50", nil, map[string]string{
		"Accept-Language": "zh-CN,zh;q=0.9",
	})
	if recZH.Code != http.StatusOK {
		t.Fatalf("expected 200 for q=ORDERS, got %d: %s", recZH.Code, recZH.Body.String())
	}
	var respZH store.UnifiedSearchResponse
	if err := json.Unmarshal(recZH.Body.Bytes(), &respZH); err != nil {
		t.Fatalf("unmarshal zh resp: %v", err)
	}
	// Seeded data has 4 requests (/orders/*), 1 collection (Order API), 2 mock routes (/orders/*) = 7 hits
	if len(respZH.Entries) < 6 {
		t.Fatalf("expected at least 6 hits for ORDERS (requests + mocks), got %d", len(respZH.Entries))
	}
	for _, e := range respZH.Entries {
		if e.ID == "" || e.Title == "" {
			t.Fatalf("entry missing id or title: %+v", e)
		}
		if e.Open == nil || e.Open.Key != "home" || len(e.Open.Query) == 0 {
			t.Fatalf("entry missing open.key=home or open.query: %+v", e)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("entry has >3 tags: %+v", e.Tags)
		}
		for _, tg := range e.Tags {
			if !validTones[tg.Tone] {
				t.Fatalf("invalid tag tone %q on entry %s", tg.Tone, e.ID)
			}
		}
	}

	// Verify Accept-Language English localization
	recEN := doReq(t, srv, http.MethodGet, "/api/unified-search?term=order&limit=50", nil, map[string]string{
		"Accept-Language": "en-US,en;q=0.9",
	})
	if recEN.Code != http.StatusOK {
		t.Fatalf("expected 200 for en search, got %d", recEN.Code)
	}
	if !strings.Contains(recEN.Body.String(), `"Collection"`) || !strings.Contains(recEN.Body.String(), `"Active"`) {
		t.Fatalf("expected English localized tags (Collection, Active), got: %s", recEN.Body.String())
	}

	// 4. Cursor pagination across all hits with limit=2
	seenIDs := make(map[string]bool)
	cursor := ""
	pages := 0
	for {
		u := "/api/unified-search?term=order&limit=2"
		if cursor != "" {
			u += "&cursor=" + cursor
		}
		recPage := doReq(t, srv, http.MethodGet, u, nil, nil)
		if recPage.Code != http.StatusOK {
			t.Fatalf("page %d failed: %d", pages, recPage.Code)
		}
		var page store.UnifiedSearchResponse
		if err := json.Unmarshal(recPage.Body.Bytes(), &page); err != nil {
			t.Fatalf("unmarshal page %d: %v", pages, err)
		}
		if len(page.Entries) == 0 || len(page.Entries) > 2 {
			t.Fatalf("page %d unexpected size %d", pages, len(page.Entries))
		}
		for _, e := range page.Entries {
			if seenIDs[e.ID] {
				t.Fatalf("duplicate entry %s across pagination pages", e.ID)
			}
			seenIDs[e.ID] = true
		}
		pages++
		if !page.IsPaginated {
			if page.Cursor != "" {
				t.Fatalf("expected empty cursor when isPaginated=false, got %q", page.Cursor)
			}
			break
		}
		if page.Cursor == "" {
			t.Fatalf("expected non-empty cursor when isPaginated=true")
		}
		cursor = page.Cursor
		if pages > 20 {
			t.Fatalf("pagination did not terminate")
		}
	}
	if pages < 3 {
		t.Fatalf("expected >=3 pages with limit=2, got %d", pages)
	}

	// Out-of-bounds cursor returns empty safely
	recOOB := doReq(t, srv, http.MethodGet, "/api/unified-search?term=order&limit=10&cursor=999", nil, nil)
	if recOOB.Code != http.StatusOK {
		t.Fatalf("expected 200 for OOB cursor, got %d", recOOB.Code)
	}
	var oobResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recOOB.Body.Bytes(), &oobResp)
	if len(oobResp.Entries) != 0 || oobResp.IsPaginated || oobResp.Cursor != "" {
		t.Fatalf("expected empty OOB response, got %+v", oobResp)
	}

	// 5. Permission visibility scope:
	// User 10 creates a private draft collection + request + private draft mock,
	// and a restricted shared collection shared only with User 30, plus an archived collection.
	privCol, err := st.CreateCollection(store.Collection{
		Name:      "PrivateAlphaSecretCol",
		Status:    "draft",
		OwnerID:   10,
		OwnerName: "User 10",
	})
	if err != nil {
		t.Fatalf("create private col: %v", err)
	}
	privReq, _, err := st.CreateRequest(store.APIRequest{
		CollectionID: privCol.ID,
		Name:         "PrivateAlphaEndpoint",
		Method:       "DELETE",
		Path:         "/private-alpha/item",
		UpdatedBy:    10,
		UpdatedByName: "User 10",
	}, "init")
	if err != nil {
		t.Fatalf("create private req: %v", err)
	}
	_, err = st.CreateMockRoute(store.MockRoute{
		Namespace:    "priv-ns",
		RequestID:    privReq.ID,
		Name:         "PrivateAlphaMock",
		Method:       "DELETE",
		PathTemplate: "/private-alpha/item",
		Status:       "draft",
		OwnerID:      10,
		OwnerName:    "User 10",
	}, nil, "")
	if err != nil {
		t.Fatalf("create private mock: %v", err)
	}

	restrictedCol, err := st.CreateCollection(store.Collection{
		Name:          "RestrictedBetaCol",
		Status:        "shared",
		OwnerID:       10,
		OwnerName:     "User 10",
		SharedUserIDs: []int{30},
	})
	if err != nil {
		t.Fatalf("create restricted col: %v", err)
	}
	_, _, err = st.CreateRequest(store.APIRequest{
		CollectionID:  restrictedCol.ID,
		Name:          "RestrictedBetaEndpoint",
		Method:        "POST",
		Path:          "/restricted-beta/run",
		UpdatedBy:     10,
		UpdatedByName: "User 10",
	}, "init")
	if err != nil {
		t.Fatalf("create restricted req: %v", err)
	}

	_, err = st.CreateCollection(store.Collection{
		Name:      "ArchivedGammaCol",
		Status:    "archived",
		OwnerID:   10,
		OwnerName: "User 10",
	})
	if err != nil {
		t.Fatalf("create archived col: %v", err)
	}

	// User 10 (owner, member) sees PrivateAlpha* (collection + request + mock)
	recOwner := doReq(t, srv, http.MethodGet, "/api/unified-search?term=PrivateAlpha", nil, map[string]string{
		"X-Dev-User-Id": "10",
		"X-Dev-Role":    "member",
	})
	var ownerResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recOwner.Body.Bytes(), &ownerResp)
	if len(ownerResp.Entries) != 3 {
		t.Fatalf("owner expected 3 PrivateAlpha entries (req+col+mock), got %d: %+v", len(ownerResp.Entries), ownerResp.Entries)
	}

	// User 20 (other non-admin member) MUST see 0 PrivateAlpha entries and 0 RestrictedBeta entries
	recOtherPriv := doReq(t, srv, http.MethodGet, "/api/unified-search?term=PrivateAlpha", nil, map[string]string{
		"X-Dev-User-Id": "20",
		"X-Dev-Role":    "member",
	})
	var otherPrivResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recOtherPriv.Body.Bytes(), &otherPrivResp)
	if len(otherPrivResp.Entries) != 0 {
		t.Fatalf("non-owner member MUST NOT see private draft entries, got %+v", otherPrivResp.Entries)
	}

	recOtherRestr := doReq(t, srv, http.MethodGet, "/api/unified-search?term=RestrictedBeta", nil, map[string]string{
		"X-Dev-User-Id": "20",
		"X-Dev-Role":    "member",
	})
	var otherRestrResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recOtherRestr.Body.Bytes(), &otherRestrResp)
	if len(otherRestrResp.Entries) != 0 {
		t.Fatalf("unshared member MUST NOT see restricted shared entries, got %+v", otherRestrResp.Entries)
	}

	// User 30 (explicitly shared member) sees RestrictedBeta collection + request
	recShared := doReq(t, srv, http.MethodGet, "/api/unified-search?term=RestrictedBeta", nil, map[string]string{
		"X-Dev-User-Id": "30",
		"X-Dev-Role":    "member",
	})
	var sharedResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recShared.Body.Bytes(), &sharedResp)
	if len(sharedResp.Entries) != 2 {
		t.Fatalf("shared member expected 2 RestrictedBeta entries, got %d", len(sharedResp.Entries))
	}

	// Admin sees PrivateAlpha entries, but archived collections remain excluded
	recAdminPriv := doReq(t, srv, http.MethodGet, "/api/unified-search?term=PrivateAlpha", nil, map[string]string{
		"X-Dev-User-Id": "1",
		"X-Dev-Role":    "admin",
	})
	var adminPrivResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recAdminPriv.Body.Bytes(), &adminPrivResp)
	if len(adminPrivResp.Entries) != 3 {
		t.Fatalf("admin expected 3 PrivateAlpha entries, got %d", len(adminPrivResp.Entries))
	}

	recArchived := doReq(t, srv, http.MethodGet, "/api/unified-search?term=ArchivedGamma", nil, map[string]string{
		"X-Dev-User-Id": "1",
		"X-Dev-Role":    "admin",
	})
	var archivedResp store.UnifiedSearchResponse
	_ = json.Unmarshal(recArchived.Body.Bytes(), &archivedResp)
	if len(archivedResp.Entries) != 0 {
		t.Fatalf("archived collections should be excluded from unified search, got %+v", archivedResp.Entries)
	}
}
