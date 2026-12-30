package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/dootask/trade-docs/internal/auth"
	"github.com/dootask/trade-docs/internal/config"
	"github.com/dootask/trade-docs/internal/db"
	"github.com/dootask/trade-docs/internal/model"
)

func setupSearchTestServer(t *testing.T) (*Server, func()) {
	t.Helper()
	database, err := db.Open(db.Options{
		Path:     ":memory:",
		SkipSeed: false,
	})
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	cfg := &config.Config{
		Port:      "3000",
		StaticDir: t.TempDir(),
		Version:   "0.1.0-test",
		SkipSeed:  false,
	}
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "admin-token":
			return &model.User{
				ID:            101,
				Nickname:      "Admin",
				IsSystemAdmin: true,
				DepartmentIDs: []int{1},
				Roles:         []string{model.RoleAdmin, model.RoleSupervisor, model.RoleMerchandiser, model.RoleSales},
			}, nil
		case "supervisor-token":
			return &model.User{
				ID:            102,
				Nickname:      "Supervisor",
				DepartmentIDs: []int{1},
				Roles:         []string{model.RoleSupervisor, model.RoleMerchandiser},
			}, nil
		case "dept42-token":
			return &model.User{
				ID:            201,
				Nickname:      "Merchandiser Dept42",
				DepartmentIDs: []int{42},
				Roles:         []string{model.RoleMerchandiser},
			}, nil
		case "dept99-sales-token":
			return &model.User{
				ID:            202,
				Nickname:      "Sales Dept99",
				DepartmentIDs: []int{99},
				Roles:         []string{model.RoleSales},
			}, nil
		case "owner-token":
			return &model.User{
				ID:            301,
				Nickname:      "Shipment Owner",
				DepartmentIDs: []int{88},
				Roles:         []string{model.RoleSales},
			}, nil
		default:
			return nil, nil
		}
	}
	authenticator := auth.NewAuthenticator(cfg, database, verifier)
	srv := NewServer(cfg, database, authenticator)
	return srv, func() { _ = database.Close() }
}

func doSearchReq(t *testing.T, srv *Server, path, token, acceptLang string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if acceptLang != "" {
		req.Header.Set("Accept-Language", acceptLang)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func decodeSearchResp(t *testing.T, rec *httptest.ResponseRecorder) model.UnifiedSearchResponse {
	t.Helper()
	var resp model.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode unified search response: %v (body=%s)", err, rec.Body.String())
	}
	return resp
}

func TestUnifiedSearch_AuthRequired(t *testing.T) {
	srv, cleanup := setupSearchTestServer(t)
	defer cleanup()

	recNoToken := doSearchReq(t, srv, "/api/unified-search?term=SHP", "", "zh")
	if recNoToken.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", recNoToken.Code)
	}

	recBadToken := doSearchReq(t, srv, "/api/unified-search?term=SHP", "invalid-token", "zh")
	if recBadToken.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 with invalid token, got %d", recBadToken.Code)
	}
}

func TestUnifiedSearch_EmptyTermAndFallbackQ(t *testing.T) {
	srv, cleanup := setupSearchTestServer(t)
	defer cleanup()

	recEmpty := doSearchReq(t, srv, "/api/unified-search?term=%20%20", "admin-token", "zh")
	if recEmpty.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recEmpty.Code)
	}
	resp := decodeSearchResp(t, recEmpty)
	if len(resp.Entries) != 0 || resp.IsPaginated || resp.Cursor != "" {
		t.Fatalf("expected empty response for blank term, got %+v", resp)
	}

	// Fallback `q` parameter and `/apps/trade-docs/api/unified-search` prefix routing
	recQ := doSearchReq(t, srv, "/apps/trade-docs/api/unified-search?q=SHP-202612-001", "admin-token", "en")
	if recQ.Code != http.StatusOK {
		t.Fatalf("expected 200 for q fallback, got %d", recQ.Code)
	}
	respQ := decodeSearchResp(t, recQ)
	if len(respQ.Entries) == 0 || respQ.Entries[0].ID != "shipment:shp-202612-001" {
		t.Fatalf("expected SHP-202612-001 hit via q fallback, got %+v", respQ.Entries)
	}
}

func TestUnifiedSearch_HitsAcrossEntitiesAndContractCompliance(t *testing.T) {
	srv, cleanup := setupSearchTestServer(t)
	defer cleanup()

	allowedTones := []string{"success", "danger", "warning", "info", "muted"}

	cases := []struct {
		name     string
		term     string
		lang     string
		wantID   string
		wantTab  string
		wantTag0 string
	}{
		{
			name:     "shipment by invoice number (zh)",
			term:     "CI-202612-001",
			lang:     "zh-CN,zh;q=0.9",
			wantID:   "shipment:shp-202612-001",
			wantTab:  "workbench",
			wantTag0: "出运单证",
		},
		{
			name:     "shipment by container number (en)",
			term:     "MSCU8492014",
			lang:     "en-US,en;q=0.9",
			wantID:   "shipment:shp-202612-001",
			wantTab:  "workbench",
			wantTag0: "Shipment",
		},
		{
			name:     "source order by order_no (zh)",
			term:     "ORD-202612-1003",
			lang:     "zh",
			wantID:   "order:ord-1003",
			wantTab:  "masters",
			wantTag0: "来源订单",
		},
		{
			name:     "party by zh name (zh)",
			term:     "东方海平线",
			lang:     "zh",
			wantID:   "party:pty-shipper-sh",
			wantTab:  "masters",
			wantTag0: "往来抬头",
		},
		{
			name:     "goods by leading-zero HS code (en)",
			term:     "0805100010",
			lang:     "en",
			wantID:   "goods:gds-hub-003",
			wantTab:  "masters",
			wantTag0: "Goods",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := doSearchReq(t, srv, "/api/unified-search?term="+tc.term+"&limit=20", "admin-token", tc.lang)
			if rec.Code != http.StatusOK {
				t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
			}
			resp := decodeSearchResp(t, rec)
			var found *model.UnifiedSearchEntry
			for i := range resp.Entries {
				e := &resp.Entries[i]
				// Validate contract on every single entry
				if e.ID == "" || e.Title == "" {
					t.Fatalf("entry missing id or title: %+v", e)
				}
				if strings.ContainsAny(e.Desc, "\r\n") {
					t.Fatalf("desc must be single-line plain text: %q", e.Desc)
				}
				if len(e.Tags) > 3 {
					t.Fatalf("entry has >3 tags: %+v", e.Tags)
				}
				for _, tg := range e.Tags {
					if !slices.Contains(allowedTones, tg.Tone) {
						t.Fatalf("invalid tag tone %q in %+v", tg.Tone, e)
					}
					if strings.Contains(strings.ToLower(tg.Name), "dootask") {
						t.Fatalf("OEM white-label violation in tag: %q", tg.Name)
					}
				}
				if e.Activity == "" {
					t.Fatalf("missing activity timestamp in %+v", e)
				}
				if _, err := time.Parse("2006-01-02 15:04:05", e.Activity); err != nil {
					t.Fatalf("invalid activity timestamp %q: %v", e.Activity, err)
				}
				if e.Open == nil || e.Open.Key != "home" {
					t.Fatalf("expected open.key=home, got %+v", e.Open)
				}
				for k, v := range e.Open.Query {
					switch v.(type) {
					case string, float64, bool:
					default:
						t.Fatalf("non-flat query param %s=%T in %+v", k, v, e.Open.Query)
					}
				}
				if e.ID == tc.wantID {
					found = e
				}
			}
			if found == nil {
				t.Fatalf("expected entry %q for term %q, got %+v", tc.wantID, tc.term, resp.Entries)
			}
			if found.Open.Query["tab"] != tc.wantTab {
				t.Fatalf("expected open.query.tab=%q, got %+v", tc.wantTab, found.Open.Query)
			}
			if len(found.Tags) == 0 || found.Tags[0].Name != tc.wantTag0 {
				t.Fatalf("expected localized first tag %q, got %+v", tc.wantTag0, found.Tags)
			}
		})
	}
}

func TestUnifiedSearch_VisibilityAndInternalFieldProtection(t *testing.T) {
	srv, cleanup := setupSearchTestServer(t)
	defer cleanup()

	now := time.Now().UTC().Format(time.RFC3339)

	// Insert a department-scoped party (dept 42) and a deactivated party
	_, err := srv.db.Exec(`
		INSERT INTO parties (id, party_type, code, name_en, name_zh, country_code, country_name, department_id, is_active, version, created_at, updated_at)
		VALUES
		('pty-secret-d42', 'consignee', 'SECRET-D42', 'DEPT42 PRIVATE BUYER', '部门42专属客户', 'DE', 'Germany', 42, 1, 1, ?, ?),
		('pty-inactive', 'consignee', 'INACT-01', 'DEACTIVATED ARCHIVE BUYER', '已停用客户', 'FR', 'France', 0, 0, 1, ?, ?)`,
		now, now, now, now,
	)
	if err != nil {
		t.Fatalf("insert parties: %v", err)
	}

	// Insert a department-scoped shipment (dept 42, owner 301) with sensitive internal_notes
	_, err = srv.db.Exec(`
		INSERT INTO shipments (
			id, shipment_no, invoice_no, packing_list_no, si_no, status,
			shipper_id, consignee_id, notify_party_id, department_id,
			incoterm, incoterm_version, port_of_loading, port_of_discharge, destination_country,
			transport_mode, currency, rounding_decimals, reviewer_user_id, owner_user_id,
			internal_notes, created_by, created_at, updated_at
		) VALUES (
			'shp-secret-d42', 'SHP-D42-999', 'CI-D42-999', 'PL-D42-999', 'SI-D42-999', 'draft',
			'pty-shipper-sh', 'pty-secret-d42', '', 42,
			'FOB', 'Incoterms 2020', 'Ningbo', 'Hamburg', 'Germany',
			'SEA', 'EUR', 2, 0, 301,
			'TOPSECRET_MARGIN_77PCT', 301, ?, ?
		)`, now, now)
	if err != nil {
		t.Fatalf("insert shipment: %v", err)
	}

	// Insert a deactivated goods item
	_, err = srv.db.Exec(`
		INSERT INTO goods (id, sku, name_en, name_zh, hs_code, internal_cost, is_active, version, created_at, updated_at)
		VALUES ('gds-inactive', 'SKU-INACT-99', 'RETIRED GADGET', '停产商品', '9999000000', 'SECRET_COST_999', 0, 1, ?, ?)`,
		now, now,
	)
	if err != nil {
		t.Fatalf("insert goods: %v", err)
	}

	// 1. User in dept 99 (sales) MUST NOT see dept 42 shipment or dept 42 party
	recDept99 := doSearchReq(t, srv, "/api/unified-search?term=D42&limit=20", "dept99-sales-token", "zh")
	respDept99 := decodeSearchResp(t, recDept99)
	if len(respDept99.Entries) != 0 {
		t.Fatalf("dept 99 user should NOT see dept 42 records, got %+v", respDept99.Entries)
	}

	// 2. User in dept 42 MUST see both dept 42 shipment and dept 42 party
	recDept42 := doSearchReq(t, srv, "/api/unified-search?term=D42&limit=20", "dept42-token", "zh")
	respDept42 := decodeSearchResp(t, recDept42)
	ids42 := make([]string, 0, len(respDept42.Entries))
	for _, e := range respDept42.Entries {
		ids42 = append(ids42, e.ID)
	}
	if !slices.Contains(ids42, "shipment:shp-secret-d42") || !slices.Contains(ids42, "party:pty-secret-d42") {
		t.Fatalf("dept 42 user should see dept 42 shipment and party, got %v", ids42)
	}

	// 3. Shipment owner (user 301, dept 88) MUST see their own shipment even though dept is 42,
	//    but NOT the dept 42 party (since user is in dept 88)
	recOwner := doSearchReq(t, srv, "/api/unified-search?term=D42&limit=20", "owner-token", "zh")
	respOwner := decodeSearchResp(t, recOwner)
	idsOwner := make([]string, 0, len(respOwner.Entries))
	for _, e := range respOwner.Entries {
		idsOwner = append(idsOwner, e.ID)
	}
	if !slices.Contains(idsOwner, "shipment:shp-secret-d42") {
		t.Fatalf("owner should see own shipment, got %v", idsOwner)
	}
	if slices.Contains(idsOwner, "party:pty-secret-d42") {
		t.Fatalf("non-dept42 owner should NOT see dept42-scoped party, got %v", idsOwner)
	}

	// 4. Supervisor & Admin MUST see all dept 42 records
	for _, tok := range []string{"supervisor-token", "admin-token"} {
		rec := doSearchReq(t, srv, "/api/unified-search?term=D42&limit=20", tok, "en")
		resp := decodeSearchResp(t, rec)
		ids := make([]string, 0, len(resp.Entries))
		for _, e := range resp.Entries {
			ids = append(ids, e.ID)
		}
		if !slices.Contains(ids, "shipment:shp-secret-d42") || !slices.Contains(ids, "party:pty-secret-d42") {
			t.Fatalf("%s should see dept 42 shipment & party, got %v", tok, ids)
		}
	}

	// 5. Deactivated parties & goods MUST NOT appear even for admin
	recInact := doSearchReq(t, srv, "/api/unified-search?term=INACT&limit=20", "admin-token", "en")
	respInact := decodeSearchResp(t, recInact)
	if len(respInact.Entries) != 0 {
		t.Fatalf("deactivated records must not appear in search, got %+v", respInact.Entries)
	}

	// 6. internal_notes and internal_cost MUST NOT be matched or leaked in search results
	recSecret := doSearchReq(t, srv, "/api/unified-search?term=TOPSECRET_MARGIN_77PCT&limit=20", "admin-token", "en")
	respSecret := decodeSearchResp(t, recSecret)
	if len(respSecret.Entries) != 0 {
		t.Fatalf("internal_notes must not be searchable, got %+v", respSecret.Entries)
	}
	recSeedNote := doSearchReq(t, srv, "/api/unified-search?term=Internal%20margin&limit=20", "admin-token", "en")
	respSeedNote := decodeSearchResp(t, recSeedNote)
	if len(respSeedNote.Entries) != 0 {
		t.Fatalf("seeded internal_notes must not be searchable, got %+v", respSeedNote.Entries)
	}
	// Ensure no response body leaks internal_cost or internal_notes when searching valid term
	recAll := doSearchReq(t, srv, "/api/unified-search?term=2026&limit=50", "admin-token", "en")
	if strings.Contains(recAll.Body.String(), "TOPSECRET_MARGIN") || strings.Contains(recAll.Body.String(), "Internal margin") {
		t.Fatalf("internal_notes leaked in search response: %s", recAll.Body.String())
	}
}

func TestUnifiedSearch_PaginationAndLimitClamping(t *testing.T) {
	srv, cleanup := setupSearchTestServer(t)
	defer cleanup()

	// Seed has multiple entries matching "2026" (3 shipments + 3 source orders = 6 hits)
	seen := map[string]bool{}
	cursor := ""
	pages := 0
	for {
		path := "/api/unified-search?term=2026&limit=2"
		if cursor != "" {
			path += "&cursor=" + cursor
		}
		rec := doSearchReq(t, srv, path, "admin-token", "zh")
		if rec.Code != http.StatusOK {
			t.Fatalf("page %d failed: %d", pages, rec.Code)
		}
		resp := decodeSearchResp(t, rec)
		pages++
		if len(resp.Entries) == 0 {
			t.Fatalf("page %d unexpectedly empty", pages)
		}
		if len(resp.Entries) > 2 {
			t.Fatalf("page %d exceeded limit=2: got %d", pages, len(resp.Entries))
		}
		for _, e := range resp.Entries {
			if seen[e.ID] {
				t.Fatalf("duplicate entry %q across cursor pages", e.ID)
			}
			seen[e.ID] = true
		}
		if !resp.IsPaginated {
			if resp.Cursor != "" {
				t.Fatalf("expected empty cursor when !isPaginated, got %q", resp.Cursor)
			}
			break
		}
		if resp.Cursor == "" {
			t.Fatalf("expected non-empty cursor when isPaginated=true")
		}
		cursor = resp.Cursor
		if pages > 20 {
			t.Fatalf("pagination loop did not terminate")
		}
	}
	if len(seen) < 6 {
		t.Fatalf("expected >= 6 unique hits for '2026', got %d", len(seen))
	}

	// Out-of-range cursor returns empty and !isPaginated
	recOOB := doSearchReq(t, srv, "/api/unified-search?term=2026&limit=5&cursor=999", "admin-token", "zh")
	respOOB := decodeSearchResp(t, recOOB)
	if len(respOOB.Entries) != 0 || respOOB.IsPaginated || respOOB.Cursor != "" {
		t.Fatalf("expected empty non-paginated response for out-of-range cursor, got %+v", respOOB)
	}

	// Limit clamping: limit=0 -> clamped to 1; limit=999 -> clamped to 50
	recZero := doSearchReq(t, srv, "/api/unified-search?term=2026&limit=0", "admin-token", "zh")
	respZero := decodeSearchResp(t, recZero)
	if len(respZero.Entries) != 1 || !respZero.IsPaginated || respZero.Cursor != "1" {
		t.Fatalf("expected limit=0 clamped to 1 with cursor=1, got %+v", respZero)
	}
}
