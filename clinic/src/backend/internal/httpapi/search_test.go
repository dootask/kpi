package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dootask/clinic/internal/auth"
	"github.com/dootask/clinic/internal/config"
	"github.com/dootask/clinic/internal/db"
	"github.com/dootask/clinic/internal/httpapi"
	"github.com/dootask/clinic/internal/model"
	"github.com/dootask/clinic/internal/seed"
	"github.com/dootask/clinic/internal/service"
)

func setupSearchTestServer(t *testing.T) (*httpapi.Server, *service.Service) {
	t.Helper()
	tmp := t.TempDir()
	cfg := &config.Config{
		Port:         "0",
		DataDir:      tmp,
		StaticDir:    filepath.Join(tmp, "public"),
		ClinicName:   "康宁门诊部",
		Timezone:     "Asia/Shanghai",
		MaxUploadMB:  20,
		AdminUserIDs: []int64{1},
		Version:      "0.1.0-test",
	}
	sqlDB, err := db.Open(tmp)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := seed.EnsureSeed(sqlDB, tmp, false); err != nil {
		t.Fatalf("seed db: %v", err)
	}
	svc := service.New(sqlDB, cfg)
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok-admin":
			return &model.User{ID: 1, Nickname: "诊所管理员", IsSystemAdmin: true, Role: "admin"}, nil
		case "tok-doctor":
			return &model.User{ID: 2, Nickname: "刘医生", Role: "doctor"}, nil
		case "tok-frontdesk":
			return &model.User{ID: 3, Nickname: "门诊前台", Role: "frontdesk"}, nil
		case "tok-viewer":
			return &model.User{ID: 4, Nickname: "受限访客", Role: "patient_self"}, nil
		default:
			return nil, fmt.Errorf("invalid token")
		}
	}
	authenticator := auth.NewAuthenticator(cfg, verifier, svc.ResolveStaffRole)
	return httpapi.NewServer(cfg, authenticator, svc), svc
}

func assertValidSearchResponse(t *testing.T, raw []byte, resp model.UnifiedSearchResponse) {
	t.Helper()
	allowedTones := map[string]bool{
		"success": true,
		"danger":  true,
		"warning": true,
		"info":    true,
		"muted":   true,
	}

	// Verify exact JSON shape of top-level keys and explicit icon:"" on entries
	var rawObj map[string]any
	if err := json.Unmarshal(raw, &rawObj); err != nil {
		t.Fatalf("invalid json: %v", err)
	}
	if _, ok := rawObj["entries"]; !ok {
		t.Fatalf("missing entries key in %s", string(raw))
	}
	if _, ok := rawObj["isPaginated"]; !ok {
		t.Fatalf("missing isPaginated key in %s", string(raw))
	}
	if _, ok := rawObj["cursor"]; !ok {
		t.Fatalf("missing cursor key in %s", string(raw))
	}

	if rawEntries, ok := rawObj["entries"].([]any); ok {
		for idx, item := range rawEntries {
			m, ok := item.(map[string]any)
			if !ok {
				t.Fatalf("entry %d is not an object", idx)
			}
			iconVal, hasIcon := m["icon"]
			if !hasIcon || iconVal != "" {
				t.Fatalf("entry %d must include icon:\"\", got has=%v val=%#v", idx, hasIcon, iconVal)
			}
			if openObj, ok := m["open"].(map[string]any); ok {
				if qObj, ok := openObj["query"].(map[string]any); ok {
					for k, v := range qObj {
						switch v.(type) {
						case string, float64, bool:
						default:
							t.Fatalf("entry %d open.query[%q] must be flat string/number/bool, got %T", idx, k, v)
						}
					}
				}
			}
		}
	}

	if len(resp.Entries) == 0 && resp.IsPaginated {
		t.Fatalf("isPaginated must be false when entries is empty")
	}

	for _, e := range resp.Entries {
		if e.ID == "" || e.Title == "" {
			t.Fatalf("entry missing id/title: %+v", e)
		}
		if e.Icon != "" {
			t.Fatalf("expected empty icon, got %q", e.Icon)
		}
		if strings.ContainsAny(e.Desc, "\r\n") {
			t.Fatalf("desc must be single-line plain text: %q", e.Desc)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("entry %s has %d tags (max 3): %+v", e.ID, len(e.Tags), e.Tags)
		}
		for _, tag := range e.Tags {
			if !allowedTones[tag.Tone] {
				t.Fatalf("entry %s has invalid tag tone %q", e.ID, tag.Tone)
			}
			if tag.Name == "" {
				t.Fatalf("entry %s has empty tag name", e.ID)
			}
		}
		if e.Open == nil || e.Open.Key != "home" {
			t.Fatalf("entry %s must have open.key == \"home\", got %+v", e.ID, e.Open)
		}
		if len(e.Open.Query) == 0 {
			t.Fatalf("entry %s missing open.query", e.ID)
		}
	}
}

func TestUnifiedSearchAuthAndEmptyTerm(t *testing.T) {
	srv, _ := setupSearchTestServer(t)
	h := srv.Handler()

	// 1. Unauthenticated -> 401 on both /api and /apps/clinic/api
	for _, path := range []string{
		"/api/unified-search?term=PT-260505-018",
		"/apps/clinic/api/unified-search?term=PT-260505-018",
	} {
		rec := doReq(t, h, http.MethodGet, path, "", nil, nil)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 for unauthenticated %s, got %d", path, rec.Code)
		}
		recBad := doReq(t, h, http.MethodGet, path, "invalid-token", nil, nil)
		if recBad.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 for invalid token %s, got %d", path, recBad.Code)
		}
	}

	// 2. Empty and whitespace term -> 200 empty list
	for _, path := range []string{
		"/api/unified-search",
		"/api/unified-search?term=",
		"/api/unified-search?term=%20%20&q=",
	} {
		rec := doReq(t, h, http.MethodGet, path, "tok-doctor", nil, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for %s, got %d: %s", path, rec.Code, rec.Body.String())
		}
		var resp model.UnifiedSearchResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		assertValidSearchResponse(t, rec.Body.Bytes(), resp)
		if len(resp.Entries) != 0 || resp.IsPaginated || resp.Cursor != "" {
			t.Fatalf("expected empty response for %s, got %+v", path, resp)
		}
	}
}

func TestUnifiedSearchEntitiesPrivacyMaskingAndPrefix(t *testing.T) {
	srv, _ := setupSearchTestServer(t)
	h := srv.Handler()

	// Create a new patient with explicit raw phone, ID doc, and sensitive allergy to verify masking
	recPat := doReq(t, h, http.MethodPost, "/api/patients", "tok-doctor", map[string]any{
		"patient_code":    "PT-MASK-999",
		"full_name":       "张伟强",
		"gender":          "male",
		"birth_date":      "1990-01-15",
		"phone":           "13912345678",
		"id_doc_masked":   "440101199001151234",
		"allergy_summary": "头孢菌素严重过敏史",
	}, nil)
	if recPat.Code != http.StatusCreated {
		t.Fatalf("create patient failed: %d %s", recPat.Code, recPat.Body.String())
	}

	// 1. Search by PRD patient code via /apps/clinic/api/unified-search prefix + q fallback
	rec := doReq(t, h, http.MethodGet, "/apps/clinic/api/unified-search?q=PT-260505-018", "tok-doctor", nil, map[string]string{
		"Accept-Language": "zh-CN",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp model.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	assertValidSearchResponse(t, rec.Body.Bytes(), resp)

	// Doctor should hit appointment, patient, and encounter for PT-260505-018
	foundKinds := map[string]bool{}
	for _, e := range resp.Entries {
		prefix := strings.SplitN(e.ID, ":", 2)[0]
		foundKinds[prefix] = true
	}
	for _, want := range []string{"apt", "pat", "enc"} {
		if !foundKinds[want] {
			t.Fatalf("expected %s hit for doctor searching PT-260505-018, got entries: %+v", want, resp.Entries)
		}
	}

	// CRITICAL PRIVACY ASSERTIONS on PT-260505-018 response
	rawBody := rec.Body.String()
	for _, secret := range []string{
		"陈思远",                  // full patient name
		"4401**********121X",   // ID doc
		"1991-08-14",           // birth date
		"青霉素",                 // allergy summary
		"反复咳嗽",               // chief complaint
		"急性支气管炎",             // clinical diagnosis
		"自述咳嗽一周",             // operational symptom note
		"110110000182910",      // provider license number
	} {
		if strings.Contains(rawBody, secret) {
			t.Fatalf("PRIVACY LEAK: unified search exposed %q in response: %s", secret, rawBody)
		}
	}
	if !strings.Contains(rawBody, "陈**") || !strings.Contains(rawBody, "138****6182") {
		t.Fatalf("expected masked name and masked phone in response: %s", rawBody)
	}

	// 2. Search newly created patient by full raw phone number -> hits patient, NEVER leaks raw phone/full name/ID/allergy
	recMask := doReq(t, h, http.MethodGet, "/api/unified-search?term=13912345678", "tok-doctor", nil, map[string]string{
		"Accept-Language": "en-US",
	})
	if recMask.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", recMask.Code, recMask.Body.String())
	}
	var respMask model.UnifiedSearchResponse
	_ = json.Unmarshal(recMask.Body.Bytes(), &respMask)
	assertValidSearchResponse(t, recMask.Body.Bytes(), respMask)
	if len(respMask.Entries) == 0 {
		t.Fatalf("expected hit for masked phone search")
	}
	maskRaw := recMask.Body.String()
	for _, secret := range []string{"张伟强", "13912345678", "440101199001151234", "1990-01-15", "头孢菌素"} {
		if strings.Contains(maskRaw, secret) {
			t.Fatalf("PRIVACY LEAK: raw sensitive field %q leaked in %s", secret, maskRaw)
		}
	}
	if !strings.Contains(maskRaw, "张**") || !strings.Contains(maskRaw, "139****5678") {
		t.Fatalf("expected masked name/phone for PT-MASK-999, got %s", maskRaw)
	}
	// Verify English tag localization
	if respMask.Entries[0].Tags[0].Name != "Patient" {
		t.Fatalf("expected English tag 'Patient' for Accept-Language: en-US, got %+v", respMask.Entries[0].Tags)
	}

	// 3. Oracle check: searching raw diagnosis / allergy / provider license must NOT match anything
	for _, oracleTerm := range []string{"青霉素", "急性支气管炎", "头孢菌素", "110110000182910"} {
		recOracle := doReq(t, h, http.MethodGet, "/api/unified-search?term="+url.QueryEscape(oracleTerm), "tok-admin", nil, nil)
		var r model.UnifiedSearchResponse
		_ = json.Unmarshal(recOracle.Body.Bytes(), &r)
		if len(r.Entries) != 0 {
			t.Fatalf("sensitive oracle term %q unexpectedly matched %d entries: %+v", oracleTerm, len(r.Entries), r.Entries)
		}
	}

	// 4. Provider search hits providers & omits license_no
	recProv := doReq(t, h, http.MethodGet, "/api/unified-search?term="+url.QueryEscape("刘医生"), "tok-doctor", nil, map[string]string{
		"Accept-Language": "zh-CN",
	})
	var respProv model.UnifiedSearchResponse
	_ = json.Unmarshal(recProv.Body.Bytes(), &respProv)
	assertValidSearchResponse(t, recProv.Body.Bytes(), respProv)
	hasProvider := false
	for _, e := range respProv.Entries {
		if e.ID == "prv:prv_liu_im" {
			hasProvider = true
			if e.Open.Query["tab"] != "schedule" || e.Open.Query["department"] != "内科" {
				t.Fatalf("unexpected provider open.query: %+v", e.Open.Query)
			}
		}
	}
	if !hasProvider {
		t.Fatalf("expected provider hit prv:prv_liu_im, got %+v", respProv.Entries)
	}
	if strings.Contains(recProv.Body.String(), "110110000182910") {
		t.Fatalf("provider search leaked license_no")
	}
}

func TestUnifiedSearchRBACBoundaries(t *testing.T) {
	srv, _ := setupSearchTestServer(t)
	h := srv.Handler()

	// 1. Frontdesk (OperationalWrite=true, ClinicalRead=false):
	//    Can see appointments, patients, providers; MUST NOT see encounters!
	recFD := doReq(t, h, http.MethodGet, "/api/unified-search?term=PT-260505-018", "tok-frontdesk", nil, nil)
	if recFD.Code != http.StatusOK {
		t.Fatalf("frontdesk search failed: %d %s", recFD.Code, recFD.Body.String())
	}
	var respFD model.UnifiedSearchResponse
	_ = json.Unmarshal(recFD.Body.Bytes(), &respFD)
	assertValidSearchResponse(t, recFD.Body.Bytes(), respFD)

	hasApt, hasPat, hasEnc := false, false, false
	for _, e := range respFD.Entries {
		switch strings.SplitN(e.ID, ":", 2)[0] {
		case "apt":
			hasApt = true
		case "pat":
			hasPat = true
		case "enc":
			hasEnc = true
		}
	}
	if !hasApt || !hasPat {
		t.Fatalf("frontdesk should see apt and pat hits, got %+v", respFD.Entries)
	}
	if hasEnc {
		t.Fatalf("RBAC VIOLATION: frontdesk saw clinical encounter entry: %+v", respFD.Entries)
	}

	// Frontdesk searching directly by encounter_no ENC-260505-018 must get 0 hits
	recFDEnc := doReq(t, h, http.MethodGet, "/api/unified-search?term=ENC-260505-018", "tok-frontdesk", nil, nil)
	var respFDEnc model.UnifiedSearchResponse
	_ = json.Unmarshal(recFDEnc.Body.Bytes(), &respFDEnc)
	if len(respFDEnc.Entries) != 0 {
		t.Fatalf("RBAC VIOLATION: frontdesk found encounter by ENC code: %+v", respFDEnc.Entries)
	}

	// 2. Restricted viewer / patient_self (!OperationalWrite && !ClinicalRead):
	//    Can see providers directory ONLY; MUST NOT see any patient, appointment, or encounter!
	recViewerPat := doReq(t, h, http.MethodGet, "/api/unified-search?term=PT-260505-018", "tok-viewer", nil, nil)
	var respViewerPat model.UnifiedSearchResponse
	_ = json.Unmarshal(recViewerPat.Body.Bytes(), &respViewerPat)
	if len(respViewerPat.Entries) != 0 {
		t.Fatalf("RBAC VIOLATION: viewer saw patient/appointment data: %+v", respViewerPat.Entries)
	}

	recViewerProv := doReq(t, h, http.MethodGet, "/api/unified-search?term="+url.QueryEscape("内科"), "tok-viewer", nil, nil)
	var respViewerProv model.UnifiedSearchResponse
	_ = json.Unmarshal(recViewerProv.Body.Bytes(), &respViewerProv)
	assertValidSearchResponse(t, recViewerProv.Body.Bytes(), respViewerProv)
	if len(respViewerProv.Entries) == 0 {
		t.Fatalf("viewer should see public provider directory for 内科")
	}
	for _, e := range respViewerProv.Entries {
		if !strings.HasPrefix(e.ID, "prv:") {
			t.Fatalf("RBAC VIOLATION: viewer received non-provider entry %s", e.ID)
		}
	}
}

func TestUnifiedSearchPaginationAndLimitClamping(t *testing.T) {
	srv, _ := setupSearchTestServer(t)
	h := srv.Handler()

	// Searching "260505" matches multiple appointments, patients, and encounters for admin
	recAll := doReq(t, h, http.MethodGet, "/api/unified-search?term=260505&limit=50", "tok-admin", nil, nil)
	if recAll.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recAll.Code)
	}
	var allResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recAll.Body.Bytes(), &allResp)
	assertValidSearchResponse(t, recAll.Body.Bytes(), allResp)
	if len(allResp.Entries) < 5 {
		t.Fatalf("expected at least 5 hits for 260505, got %d", len(allResp.Entries))
	}

	// Walk all pages with limit=2 and verify complete, non-overlapping pagination
	seen := map[string]bool{}
	collected := make([]string, 0, len(allResp.Entries))
	cursor := "0"
	for guard := 0; guard < 30; guard++ {
		rec := doReq(t, h, http.MethodGet, "/api/unified-search?term=260505&limit=2&cursor="+cursor, "tok-admin", nil, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("page fetch failed: %d", rec.Code)
		}
		var page model.UnifiedSearchResponse
		_ = json.Unmarshal(rec.Body.Bytes(), &page)
		assertValidSearchResponse(t, rec.Body.Bytes(), page)
		if len(page.Entries) > 2 {
			t.Fatalf("page exceeded limit=2: got %d", len(page.Entries))
		}
		for _, e := range page.Entries {
			if seen[e.ID] {
				t.Fatalf("duplicate entry %s across pagination pages", e.ID)
			}
			seen[e.ID] = true
			collected = append(collected, e.ID)
		}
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
	}
	if len(collected) != len(allResp.Entries) {
		t.Fatalf("paginated total %d != full total %d", len(collected), len(allResp.Entries))
	}

	// Limit clamping: limit=0 -> 1; negative cursor -> 0
	recClamp := doReq(t, h, http.MethodGet, "/api/unified-search?term=260505&limit=0&cursor=-5", "tok-admin", nil, nil)
	var clampResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recClamp.Body.Bytes(), &clampResp)
	assertValidSearchResponse(t, recClamp.Body.Bytes(), clampResp)
	if len(clampResp.Entries) != 1 || !clampResp.IsPaginated || clampResp.Cursor != "1" {
		t.Fatalf("unexpected clamped response: %+v", clampResp)
	}

	// Cursor past end -> empty entries, isPaginated=false, cursor=""
	recPast := doReq(t, h, http.MethodGet, "/api/unified-search?term=260505&limit=10&cursor=9999", "tok-admin", nil, nil)
	var pastResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recPast.Body.Bytes(), &pastResp)
	assertValidSearchResponse(t, recPast.Body.Bytes(), pastResp)
	if len(pastResp.Entries) != 0 || pastResp.IsPaginated || pastResp.Cursor != "" {
		t.Fatalf("expected empty end-of-results response, got %+v", pastResp)
	}
}

func TestSanitizeSearchTextMasksPII(t *testing.T) {
	in := "联系 13800138000\n证件 44010119910814121X 邮箱 doctor.test@example.com 预约 AP-260505-018"
	out := service.SanitizeSearchText(in)
	for _, secret := range []string{"13800138000", "44010119910814121X", "doctor.test@example.com", "\n"} {
		if strings.Contains(out, secret) {
			t.Fatalf("SanitizeSearchText failed to mask %q -> %q", secret, out)
		}
	}
	if !strings.Contains(out, "138****8000") || !strings.Contains(out, "4401**********121X") || !strings.Contains(out, "AP-260505-018") {
		t.Fatalf("unexpected sanitized output: %q", out)
	}
}
