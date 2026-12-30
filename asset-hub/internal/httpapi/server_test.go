package httpapi_test

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/xuri/excelize/v2"

	"github.com/dootask/asset-hub/internal/auth"
	"github.com/dootask/asset-hub/internal/config"
	"github.com/dootask/asset-hub/internal/db"
	"github.com/dootask/asset-hub/internal/httpapi"
	"github.com/dootask/asset-hub/internal/repo"
	"github.com/dootask/asset-hub/internal/service"
)

const (
	adminToken    = "dta_admin_token"
	approverToken = "dta_approver_token"
	userToken     = "dta_user_token"
	otherToken    = "dta_other_token"
	cronSecret    = "super-secret-cron-token"
)

type testEnv struct {
	srv       *httpapi.Server
	store     *repo.Store
	cfg       *config.Config
	staticDir string
	cleanup   func()
}

func newTestEnv(t *testing.T, skipSeed bool) *testEnv {
	t.Helper()
	dir := t.TempDir()
	staticDir := filepath.Join(dir, "static")
	assetsDir := filepath.Join(staticDir, "assets")
	if err := os.MkdirAll(assetsDir, 0o755); err != nil {
		t.Fatalf("mkdir static: %v", err)
	}

	// Write index.html + gzip + fake brotli payload for content negotiation testing
	indexHTML := []byte("<!doctype html><html><body>Asset Hub SPA</body></html>")
	_ = os.WriteFile(filepath.Join(staticDir, "index.html"), indexHTML, 0o644)
	_ = os.WriteFile(filepath.Join(staticDir, "index.html.br"), []byte("br-index"), 0o644)
	_ = os.WriteFile(filepath.Join(staticDir, "index.html.gz"), gzipBytes(indexHTML), 0o644)

	jsContent := []byte("console.log('asset-hub');")
	_ = os.WriteFile(filepath.Join(assetsDir, "main.hash123.js"), jsContent, 0o644)
	_ = os.WriteFile(filepath.Join(assetsDir, "main.hash123.js.br"), []byte("br-js"), 0o644)
	_ = os.WriteFile(filepath.Join(assetsDir, "main.hash123.js.gz"), gzipBytes(jsContent), 0o644)

	cfg := &config.Config{
		Port:            "3000",
		Env:             "test",
		DBPath:          filepath.Join(dir, "asset-hub.db"),
		SkipSeed:        skipSeed,
		BackupDir:       filepath.Join(dir, "backups"),
		UploadDir:       filepath.Join(dir, "uploads"),
		StaticDir:       staticDir,
		AdminUserIDs:    []int64{1},
		ApproverUserIDs: []int64{2},
		Version:         "0.3.0",
		ReleasedAt:      "2026-12-27",
		Edition:         "Community",
		Plan:            "Community",
		ChangelogURL:    "https://github.com/dootask/asset-hub/releases",
		CronSecret:      cronSecret,
		CronSchedule:    "0 * * * *",
		CronDisabled:    true,
	}

	database, err := db.Open(db.Options{Path: cfg.DBPath, SkipSeed: cfg.SkipSeed})
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}

	store := repo.NewStore(database, cfg, nil)
	verifier := func(_ context.Context, token string, _ *http.Request) (*auth.RequestUser, error) {
		switch token {
		case adminToken:
			return &auth.RequestUser{ID: "1", NumericID: 1, Nickname: "Admin", Email: "admin@test.local", IsSystemAdmin: true}, nil
		case approverToken:
			return &auth.RequestUser{ID: "2", NumericID: 2, Nickname: "Approver", Email: "approver@test.local"}, nil
		case userToken:
			return &auth.RequestUser{ID: "3", NumericID: 3, Nickname: "Employee", Email: "emp@test.local"}, nil
		case otherToken:
			return &auth.RequestUser{ID: "4", NumericID: 4, Nickname: "Other", Email: "other@test.local"}, nil
		default:
			return nil, nil
		}
	}
	authenticator := auth.NewAuthenticator(cfg, verifier)
	botSvc := service.NewNotifyBotService(store)
	srv := httpapi.NewServer(cfg, store, authenticator, botSvc)

	return &testEnv{
		srv:       srv,
		store:     store,
		cfg:       cfg,
		staticDir: staticDir,
		cleanup: func() {
			_ = database.Close()
		},
	}
}

func gzipBytes(in []byte) []byte {
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	_, _ = gz.Write(in)
	_ = gz.Close()
	return buf.Bytes()
}

func (e *testEnv) doJSON(method, path, token string, body any) *httptest.ResponseRecorder {
	var reader io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		reader = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	return rec
}

func TestGlobalStrict401AndAdmin403Gates(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	// Health check is public on both prefixes
	for _, p := range []string{"/api/health", "/apps/asset-hub/api/health"} {
		rec := env.doJSON(http.MethodGet, p, "", nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s expected 200, got %d", p, rec.Code)
		}
	}

	// All business read & write routes must strictly return 401 when unauthenticated or invalid token
	protected := []struct{ method, path string }{
		{http.MethodGet, "/api/me"},
		{http.MethodGet, "/apps/asset-hub/api/me"},
		{http.MethodGet, "/api/assets"},
		{http.MethodGet, "/apps/asset-hub/api/assets"},
		{http.MethodPost, "/api/assets"},
		{http.MethodGet, "/api/assets/AST-001"},
		{http.MethodPut, "/api/assets/AST-001"},
		{http.MethodDelete, "/api/assets/AST-001"},
		{http.MethodGet, "/api/assets/deleted"},
		{http.MethodGet, "/api/assets/categories"},
		{http.MethodPost, "/api/assets/categories"},
		{http.MethodGet, "/api/assets/export"},
		{http.MethodPost, "/api/assets/import"},
		{http.MethodGet, "/api/assets/inventory-tasks"},
		{http.MethodGet, "/api/assets/borrows/overdue"},
		{http.MethodPost, "/api/assets/borrows/overdue"},
		{http.MethodGet, "/api/approvals"},
		{http.MethodPost, "/api/approvals"},
		{http.MethodGet, "/api/consumables"},
		{http.MethodPost, "/api/consumables"},
		{http.MethodGet, "/api/consumables/alerts"},
		{http.MethodGet, "/api/consumables/operations"},
		{http.MethodGet, "/api/config/approvals"},
		{http.MethodGet, "/api/config/operations"},
		{http.MethodGet, "/api/reports/overview"},
		{http.MethodGet, "/api/reports/summary"},
		{http.MethodGet, "/api/system/config"},
		{http.MethodGet, "/api/system/companies"},
		{http.MethodGet, "/api/system/roles"},
		{http.MethodGet, "/api/system/backups"},
		{http.MethodGet, "/api/system/report-views"},
		{http.MethodGet, "/api/system/settings/alerts"},
		{http.MethodGet, "/api/system/version"},
		{http.MethodPost, "/api/downloads"},
		{http.MethodPost, "/api/uploads"},
	}

	for _, tc := range protected {
		// No token
		rec := env.doJSON(tc.method, tc.path, "", map[string]any{})
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("[no token] %s %s expected 401, got %d (%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
		// Invalid token
		rec2 := env.doJSON(tc.method, tc.path, "dta_invalid_xyz", map[string]any{})
		if rec2.Code != http.StatusUnauthorized {
			t.Errorf("[invalid token] %s %s expected 401, got %d (%s)", tc.method, tc.path, rec2.Code, rec2.Body.String())
		}
	}

	// Admin endpoints must return 403 for authenticated regular user
	adminRoutes := []struct{ method, path string }{
		{http.MethodPost, "/api/assets"},
		{http.MethodPut, "/api/assets/AST-001"},
		{http.MethodDelete, "/api/assets/AST-001"},
		{http.MethodGet, "/api/assets/deleted"},
		{http.MethodPost, "/api/assets/categories"},
		{http.MethodGet, "/api/assets/inventory-tasks"},
		{http.MethodGet, "/api/assets/borrows/overdue"},
		{http.MethodPost, "/api/assets/borrows/overdue"},
		{http.MethodPost, "/api/consumables"},
		{http.MethodGet, "/api/consumables/deleted"},
		{http.MethodPost, "/api/consumables/categories"},
		{http.MethodGet, "/api/consumables/inventory"},
		{http.MethodGet, "/api/system/config"},
		{http.MethodPost, "/api/system/companies"},
		{http.MethodPost, "/api/system/roles"},
		{http.MethodGet, "/api/system/backups"},
		{http.MethodGet, "/api/system/report-views"},
		{http.MethodGet, "/api/system/settings/alerts"},
		{http.MethodPut, "/api/config/approvals/purchase"},
		{http.MethodPut, "/api/config/operations/purchase"},
	}
	for _, tc := range adminRoutes {
		rec := env.doJSON(tc.method, tc.path, userToken, map[string]any{})
		if rec.Code != http.StatusForbidden {
			t.Errorf("[non-admin] %s %s expected 403, got %d (%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// Cron secret bypasses user token for POST /api/assets/borrows/overdue
	req := httptest.NewRequest(http.MethodPost, "/apps/asset-hub/api/assets/borrows/overdue", nil)
	req.Header.Set("X-Cron-Secret", cronSecret)
	rec := httptest.NewRecorder()
	env.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("cron overdue endpoint expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}

	// /api/me returns user and role flags
	meRec := env.doJSON(http.MethodGet, "/apps/asset-hub/api/me", adminToken, nil)
	if meRec.Code != http.StatusOK {
		t.Fatalf("GET /api/me expected 200, got %d", meRec.Code)
	}
	var meResp struct {
		Data struct {
			ID      int64 `json:"id"`
			IsAdmin bool  `json:"isAdmin"`
		} `json:"data"`
	}
	_ = json.Unmarshal(meRec.Body.Bytes(), &meResp)
	if meResp.Data.ID != 1 || !meResp.Data.IsAdmin {
		t.Fatalf("unexpected /api/me response: %s", meRec.Body.String())
	}
}

func TestCoreAssetApprovalConsumableAndBackupFlows(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	// 1. Create asset with auto-generated assetNo from Laptop prefix ("LAP")
	rec := env.doJSON(http.MethodPost, "/apps/asset-hub/api/assets", adminToken, map[string]any{
		"name":               "ThinkPad X1 Carbon",
		"category":           "Laptop",
		"status":             "idle",
		"companyCode":        "HITOSEA",
		"owner":              "IT Dept",
		"location":           "Shanghai",
		"purchaseDate":       "2026-01-10",
		"purchasePriceCents": 1299900,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create asset expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createdAsset struct {
		Data struct {
			ID      string `json:"id"`
			AssetNo string `json:"assetNo"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createdAsset)
	if !strings.HasPrefix(createdAsset.Data.AssetNo, "LAP-") {
		t.Fatalf("expected LAP- prefix assetNo, got %q", createdAsset.Data.AssetNo)
	}

	// Soft-delete -> recycle bin -> restore -> verify restored assetNo
	delRec := env.doJSON(http.MethodDelete, "/api/assets/"+createdAsset.Data.ID, adminToken, map[string]any{
		"reason": "test cleanup",
	})
	if delRec.Code != http.StatusOK {
		t.Fatalf("delete asset expected 200, got %d: %s", delRec.Code, delRec.Body.String())
	}
	if getRec := env.doJSON(http.MethodGet, "/api/assets/"+createdAsset.Data.ID, adminToken, nil); getRec.Code != http.StatusNotFound {
		t.Fatalf("soft-deleted asset should return 404, got %d", getRec.Code)
	}
	if getDelRec := env.doJSON(http.MethodGet, "/api/assets/"+createdAsset.Data.ID+"?includeDeleted=1", adminToken, nil); getDelRec.Code != http.StatusOK {
		t.Fatalf("includeDeleted=1 should return 200 for admin, got %d", getDelRec.Code)
	}
	restoreRec := env.doJSON(http.MethodPost, "/api/assets/"+createdAsset.Data.ID+"/restore", adminToken, nil)
	if restoreRec.Code != http.StatusOK {
		t.Fatalf("restore asset expected 200, got %d: %s", restoreRec.Code, restoreRec.Body.String())
	}
	var restored struct {
		Data struct {
			AssetNo string `json:"assetNo"`
		} `json:"data"`
	}
	_ = json.Unmarshal(restoreRec.Body.Bytes(), &restored)
	if restored.Data.AssetNo != createdAsset.Data.AssetNo {
		t.Fatalf("expected restored assetNo %q, got %q", createdAsset.Data.AssetNo, restored.Data.AssetNo)
	}

	// 2. Approval flow: employee submits purchase request with newAsset & CC -> other user forbidden -> CC can read -> reassign -> approve
	apvRec := env.doJSON(http.MethodPost, "/apps/asset-hub/api/approvals", userToken, map[string]any{
		"type":      "purchase",
		"title":     "Buy Studio Display",
		"reason":    "Design team monitor",
		"applicant": map[string]any{"id": "3", "name": "Employee"},
		"approver":  map[string]any{"id": "2", "name": "Approver"},
		"cc":        []map[string]any{{"id": "4", "name": "Other"}},
		"metadata": map[string]any{
			"newAsset": map[string]any{
				"name":        "Apple Studio Display",
				"category":    "Other",
				"companyCode": "HITOSEA",
			},
			"operationTemplate": map[string]any{
				"values": map[string]any{"cost": "11499.00"},
			},
		},
	})
	if apvRec.Code != http.StatusCreated {
		t.Fatalf("create approval expected 201, got %d: %s", apvRec.Code, apvRec.Body.String())
	}
	var apvCreated struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(apvRec.Body.Bytes(), &apvCreated)

	// CC recipient (user 4) can read detail
	if ccRec := env.doJSON(http.MethodGet, "/api/approvals/"+apvCreated.Data.ID+"/detail", otherToken, nil); ccRec.Code != http.StatusOK {
		t.Fatalf("CC recipient should read approval detail, got %d", ccRec.Code)
	}
	// Approver approves with syncPurchasePrice=true
	actRec := env.doJSON(http.MethodPost, "/api/approvals/"+apvCreated.Data.ID+"/actions", approverToken, map[string]any{
		"action":            "approve",
		"comment":           "Approved",
		"syncPurchasePrice": true,
	})
	if actRec.Code != http.StatusOK {
		t.Fatalf("approve expected 200, got %d: %s", actRec.Code, actRec.Body.String())
	}
	var approved struct {
		Data struct {
			Status  string  `json:"status"`
			AssetID *string `json:"assetId"`
		} `json:"data"`
	}
	_ = json.Unmarshal(actRec.Body.Bytes(), &approved)
	if approved.Data.Status != "approved" || approved.Data.AssetID == nil || *approved.Data.AssetID == "" {
		t.Fatalf("expected approved with auto-created assetId, got %s", actRec.Body.String())
	}
	// Verify auto-created asset has synced price 1149900 cents
	newAssetRec := env.doJSON(http.MethodGet, "/api/assets/"+*approved.Data.AssetID, adminToken, nil)
	if !strings.Contains(newAssetRec.Body.String(), "1149900") {
		t.Fatalf("expected synced purchasePriceCents 1149900, got %s", newAssetRec.Body.String())
	}

	// 3. Consumable operations & alert generation (via approval since outbound requires approval by default)
	consOpRec := env.doJSON(http.MethodPost, "/api/consumables/CON-001/operations", userToken, map[string]any{
		"type":          "outbound",
		"actor":         "Employee",
		"quantityDelta": -20,
		"description":   "Team dispatch",
	})
	if consOpRec.Code != http.StatusCreated {
		t.Fatalf("consumable outbound expected 201, got %d: %s", consOpRec.Code, consOpRec.Body.String())
	}
	var consOpResp struct {
		Data struct {
			ID     string `json:"id"`
			Status string `json:"status"`
		} `json:"data"`
	}
	_ = json.Unmarshal(consOpRec.Body.Bytes(), &consOpResp)
	if consOpResp.Data.Status != "pending" {
		t.Fatalf("expected pending consumable outbound before approval, got %q", consOpResp.Data.Status)
	}
	consApvRec := env.doJSON(http.MethodPost, "/api/approvals", userToken, map[string]any{
		"consumableId":          "CON-001",
		"consumableOperationId": consOpResp.Data.ID,
		"type":                  "outbound",
		"title":                 "Team dispatch outbound",
		"applicant":             map[string]any{"id": "3", "name": "Employee"},
		"approver":              map[string]any{"id": "2", "name": "Approver"},
	})
	if consApvRec.Code != http.StatusCreated {
		t.Fatalf("consumable approval expected 201, got %d: %s", consApvRec.Code, consApvRec.Body.String())
	}
	var consApv struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(consApvRec.Body.Bytes(), &consApv)
	consApprove := env.doJSON(http.MethodPost, "/api/approvals/"+consApv.Data.ID+"/actions", approverToken, map[string]any{
		"action": "approve",
	})
	if consApprove.Code != http.StatusOK {
		t.Fatalf("approve consumable outbound expected 200, got %d: %s", consApprove.Code, consApprove.Body.String())
	}
	// Quantity dropped from 24 to 4 <= safetyStock 10 => low-stock alert created
	alertsRec := env.doJSON(http.MethodGet, "/api/consumables/alerts?status=open", adminToken, nil)
	if alertsRec.Code != http.StatusOK || !strings.Contains(alertsRec.Body.String(), "CON-001") {
		t.Fatalf("expected open low-stock alert for CON-001, got %d: %s", alertsRec.Code, alertsRec.Body.String())
	}

	// 4. Short download link: create with token, fetch anonymously
	dlCreate := env.doJSON(http.MethodPost, "/apps/asset-hub/api/downloads", adminToken, map[string]any{
		"path": "/apps/asset-hub/api/assets/export?lang=zh",
	})
	if dlCreate.Code != http.StatusOK {
		t.Fatalf("create download link expected 200, got %d: %s", dlCreate.Code, dlCreate.Body.String())
	}
	var dlResp struct {
		Data struct {
			URL string `json:"url"`
		} `json:"data"`
	}
	_ = json.Unmarshal(dlCreate.Body.Bytes(), &dlResp)
	dlFetch := env.doJSON(http.MethodGet, dlResp.Data.URL, "", nil)
	if dlFetch.Code != http.StatusOK || !strings.Contains(dlFetch.Header().Get("Content-Type"), "spreadsheetml") {
		t.Fatalf("anonymous download via short link expected 200 xlsx, got %d ct=%s", dlFetch.Code, dlFetch.Header().Get("Content-Type"))
	}

	// 5. Backup create, download, and restore
	bkRec := env.doJSON(http.MethodPost, "/api/system/backups", adminToken, map[string]any{"note": "test snap"})
	if bkRec.Code != http.StatusCreated {
		t.Fatalf("create backup expected 201, got %d: %s", bkRec.Code, bkRec.Body.String())
	}
	var bkResp struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(bkRec.Body.Bytes(), &bkResp)
	bkRestore := env.doJSON(http.MethodPost, "/api/system/backups/"+bkResp.Data.ID+"/restore", adminToken, nil)
	if bkRestore.Code != http.StatusOK {
		t.Fatalf("restore backup expected 200, got %d: %s", bkRestore.Code, bkRestore.Body.String())
	}
}

func TestExcelImportAndExport(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	// Download asset template and parse it
	tplRec := env.doJSON(http.MethodGet, "/apps/asset-hub/api/assets/export/template?lang=zh", adminToken, nil)
	if tplRec.Code != http.StatusOK {
		t.Fatalf("template expected 200, got %d", tplRec.Code)
	}
	f, err := excelize.OpenReader(bytes.NewReader(tplRec.Body.Bytes()))
	if err != nil {
		t.Fatalf("open template xlsx: %v", err)
	}
	rows, err := f.GetRows(f.GetSheetName(0))
	if err != nil || len(rows) != 1 || rows[0][0] != "资产名称" {
		t.Fatalf("unexpected template rows: %v (err=%v)", rows, err)
	}

	// Append 1 valid row and upload to /api/assets/import
	sheet := f.GetSheetName(0)
	sampleRow := []any{"导入测试笔电", "IMP-001", "X1", "HITOSEA", "笔记本电脑", "使用中", "张三", "上海", "2026-02-01", "", "5999.50", "CNY", "batch"}
	for idx, val := range sampleRow {
		cell, _ := excelize.CoordinatesToCellName(idx+1, 2)
		_ = f.SetCellValue(sheet, cell, val)
	}
	var xlsxBuf bytes.Buffer
	_ = f.Write(&xlsxBuf)
	_ = f.Close()

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	part, _ := mw.CreateFormFile("file", "import.xlsx")
	_, _ = part.Write(xlsxBuf.Bytes())
	_ = mw.WriteField("allOrNothing", "1")
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/apps/asset-hub/api/assets/import", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+adminToken)
	rec := httptest.NewRecorder()
	env.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("asset import expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var impResp struct {
		Data struct {
			Imported int `json:"imported"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &impResp)
	if impResp.Data.Imported != 1 {
		t.Fatalf("expected 1 imported asset, got %d (%s)", impResp.Data.Imported, rec.Body.String())
	}

	// Export assets and verify imported row is included
	expRec := env.doJSON(http.MethodGet, "/apps/asset-hub/api/assets/export?lang=en&search=IMP-001", adminToken, nil)
	if expRec.Code != http.StatusOK {
		t.Fatalf("asset export expected 200, got %d", expRec.Code)
	}
	ef, err := excelize.OpenReader(bytes.NewReader(expRec.Body.Bytes()))
	if err != nil {
		t.Fatalf("open exported xlsx: %v", err)
	}
	defer ef.Close()
	expRows, _ := ef.GetRows(ef.GetSheetName(0))
	if len(expRows) != 2 || expRows[1][1] != "IMP-001" || expRows[1][10] != "5999.50" {
		t.Fatalf("unexpected exported rows: %v", expRows)
	}
}

func TestStaticHeadersPrecompressionAndPathTraversal(t *testing.T) {
	env := newTestEnv(t, true)
	defer env.cleanup()

	// 1. Hashed asset with Brotli negotiation + immutable cache
	req := httptest.NewRequest(http.MethodGet, "/apps/asset-hub/assets/main.hash123.js", nil)
	req.Header.Set("Accept-Encoding", "gzip, br")
	rec := httptest.NewRecorder()
	env.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("asset expected 200, got %d", rec.Code)
	}
	if rec.Header().Get("Content-Encoding") != "br" {
		t.Fatalf("expected Content-Encoding: br, got %q", rec.Header().Get("Content-Encoding"))
	}
	if !strings.Contains(rec.Header().Get("Vary"), "Accept-Encoding") {
		t.Fatalf("expected Vary: Accept-Encoding, got %q", rec.Header().Get("Vary"))
	}
	if rec.Header().Get("Cache-Control") != "public, max-age=31536000, immutable" {
		t.Fatalf("unexpected Cache-Control: %q", rec.Header().Get("Cache-Control"))
	}

	// 2. Hashed asset with Gzip negotiation
	reqGz := httptest.NewRequest(http.MethodGet, "/assets/main.hash123.js", nil)
	reqGz.Header.Set("Accept-Encoding", "gzip")
	recGz := httptest.NewRecorder()
	env.srv.ServeHTTP(recGz, reqGz)
	if recGz.Code != http.StatusOK || recGz.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected 200 gzip, got %d enc=%q", recGz.Code, recGz.Header().Get("Content-Encoding"))
	}

	// 3. SPA route fallback -> index.html with Cache-Control: no-cache
	reqSPA := httptest.NewRequest(http.MethodGet, "/apps/asset-hub/zh/assets/list", nil)
	recSPA := httptest.NewRecorder()
	env.srv.ServeHTTP(recSPA, reqSPA)
	if recSPA.Code != http.StatusOK {
		t.Fatalf("SPA route expected 200, got %d", recSPA.Code)
	}
	if recSPA.Header().Get("Cache-Control") != "no-cache" {
		t.Fatalf("SPA route expected Cache-Control: no-cache, got %q", recSPA.Header().Get("Cache-Control"))
	}
	if !strings.Contains(recSPA.Body.String(), "Asset Hub SPA") {
		t.Fatalf("expected SPA index.html body, got %q", recSPA.Body.String())
	}

	// 4. Locale & message card redirects
	reqCard := httptest.NewRequest(http.MethodGet, "/apps/asset-hub/zh?asset=AST-001&theme=dark", nil)
	recCard := httptest.NewRecorder()
	env.srv.ServeHTTP(recCard, reqCard)
	if recCard.Code != http.StatusTemporaryRedirect || recCard.Header().Get("Location") != "/apps/asset-hub/zh/assets/AST-001?theme=dark" {
		t.Fatalf("card redirect failed: code=%d loc=%q", recCard.Code, recCard.Header().Get("Location"))
	}

	// 5. Missing static assets -> 404 + Cache-Control: no-store
	for _, p := range []string{"/apps/asset-hub/assets/missing.js", "/apps/asset-hub/missing.png"} {
		r404 := httptest.NewRequest(http.MethodGet, p, nil)
		w404 := httptest.NewRecorder()
		env.srv.ServeHTTP(w404, r404)
		if w404.Code != http.StatusNotFound || w404.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("missing asset %s expected 404 + no-store, got %d cc=%q", p, w404.Code, w404.Header().Get("Cache-Control"))
		}
	}

	// 6. Path traversal -> 400 + Cache-Control: no-store
	for _, p := range []string{"/apps/asset-hub/assets/../../etc/passwd", "/apps/asset-hub/%2e%2e/secret"} {
		r400 := httptest.NewRequest(http.MethodGet, p, nil)
		w400 := httptest.NewRecorder()
		env.srv.ServeHTTP(w400, r400)
		if w400.Code != http.StatusBadRequest || w400.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("path traversal %s expected 400 + no-store, got %d cc=%q", p, w400.Code, w400.Header().Get("Cache-Control"))
		}
	}
}

func TestConsumableInventoryUploadsReportsAndCompanies(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	// 1. Consumable inventory task -> record entry -> auto-completes
	invCreate := env.doJSON(http.MethodPost, "/api/consumables/inventory", adminToken, map[string]any{
		"name":  "Q4 Stock Check",
		"owner": "Admin",
	})
	if invCreate.Code != http.StatusCreated {
		t.Fatalf("create consumable inventory expected 201, got %d: %s", invCreate.Code, invCreate.Body.String())
	}
	var invResp struct {
		Data struct {
			ID      string `json:"id"`
			Entries []struct {
				ID string `json:"id"`
			} `json:"entries"`
		} `json:"data"`
	}
	_ = json.Unmarshal(invCreate.Body.Bytes(), &invResp)
	if len(invResp.Data.Entries) < 2 {
		t.Fatalf("expected >= 2 inventory entries, got %d", len(invResp.Data.Entries))
	}
	updates := make([]map[string]any, 0, len(invResp.Data.Entries))
	for _, e := range invResp.Data.Entries {
		updates = append(updates, map[string]any{
			"id":             e.ID,
			"actualQuantity": 20,
			"actualReserved": 0,
			"note":           "counted",
		})
	}
	invUpd := env.doJSON(http.MethodPut, "/api/consumables/inventory/"+invResp.Data.ID, adminToken, map[string]any{
		"entries": updates,
	})
	if invUpd.Code != http.StatusOK || !strings.Contains(invUpd.Body.String(), `"status":"completed"`) {
		t.Fatalf("expected completed inventory task, got %d: %s", invUpd.Code, invUpd.Body.String())
	}

	// 2. Upload file (requires auth) -> public GET preview works anonymously
	var upBody bytes.Buffer
	mw := multipart.NewWriter(&upBody)
	part, _ := mw.CreateFormFile("file", "note.txt")
	_, _ = part.Write([]byte("hello attachment"))
	_ = mw.Close()
	upReq := httptest.NewRequest(http.MethodPost, "/apps/asset-hub/api/uploads", &upBody)
	upReq.Header.Set("Content-Type", mw.FormDataContentType())
	upReq.Header.Set("Authorization", "Bearer "+userToken)
	upRec := httptest.NewRecorder()
	env.srv.ServeHTTP(upRec, upReq)
	if upRec.Code != http.StatusCreated {
		t.Fatalf("upload expected 201, got %d: %s", upRec.Code, upRec.Body.String())
	}
	var upResp struct {
		Data []struct {
			URL string `json:"url"`
		} `json:"data"`
	}
	_ = json.Unmarshal(upRec.Body.Bytes(), &upResp)
	getUp := env.doJSON(http.MethodGet, upResp.Data[0].URL, "", nil)
	if getUp.Code != http.StatusOK || getUp.Body.String() != "hello attachment" {
		t.Fatalf("public upload preview expected 200 hello attachment, got %d %q", getUp.Code, getUp.Body.String())
	}

	// 3. Report views create + run
	rvCreate := env.doJSON(http.MethodPost, "/api/system/report-views", adminToken, map[string]any{
		"name":       "All Assets",
		"dataSource": "assets",
		"fields":     []string{"id", "name", "status"},
	})
	if rvCreate.Code != http.StatusCreated {
		t.Fatalf("create report view expected 201, got %d: %s", rvCreate.Code, rvCreate.Body.String())
	}
	var rvResp struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rvCreate.Body.Bytes(), &rvResp)
	rvRun := env.doJSON(http.MethodGet, "/api/system/report-views/"+rvResp.Data.ID+"/run", adminToken, nil)
	if rvRun.Code != http.StatusOK || !strings.Contains(rvRun.Body.String(), "AST-001") {
		t.Fatalf("run report view expected 200 with AST-001, got %d: %s", rvRun.Code, rvRun.Body.String())
	}

	// 4. Company in-use delete protection (409)
	delInUse := env.doJSON(http.MethodDelete, "/api/system/companies/COMP-001", adminToken, nil)
	if delInUse.Code != http.StatusConflict {
		t.Fatalf("deleting company in use expected 409, got %d: %s", delInUse.Code, delInUse.Body.String())
	}

	// 5. Consumable import & export
	cTpl := env.doJSON(http.MethodGet, "/apps/asset-hub/api/consumables/export/template?lang=en", adminToken, nil)
	if cTpl.Code != http.StatusOK {
		t.Fatalf("consumable template expected 200, got %d", cTpl.Code)
	}
	cf, err := excelize.OpenReader(bytes.NewReader(cTpl.Body.Bytes()))
	if err != nil {
		t.Fatalf("open consumable template: %v", err)
	}
	cSheet := cf.GetSheetName(0)
	cRow := []any{"Blue Pen", "PEN-001", "0.5mm", "HITOSEA", "OfficeSupplies", 50, "pcs", "Admin", "HQ", 10, "", "2.50", "CNY", "Gel pen"}
	for idx, val := range cRow {
		cell, _ := excelize.CoordinatesToCellName(idx+1, 2)
		_ = cf.SetCellValue(cSheet, cell, val)
	}
	var cBuf bytes.Buffer
	_ = cf.Write(&cBuf)
	_ = cf.Close()

	var cImpBody bytes.Buffer
	cmw := multipart.NewWriter(&cImpBody)
	cpart, _ := cmw.CreateFormFile("file", "cons.xlsx")
	_, _ = cpart.Write(cBuf.Bytes())
	_ = cmw.Close()
	cReq := httptest.NewRequest(http.MethodPost, "/api/consumables/import", &cImpBody)
	cReq.Header.Set("Content-Type", cmw.FormDataContentType())
	cReq.Header.Set("Authorization", "Bearer "+adminToken)
	cRec := httptest.NewRecorder()
	env.srv.ServeHTTP(cRec, cReq)
	if cRec.Code != http.StatusOK || !strings.Contains(cRec.Body.String(), `"imported":1`) {
		t.Fatalf("consumable import expected 200 imported=1, got %d: %s", cRec.Code, cRec.Body.String())
	}
}

func TestP0_NonAdminSelfApprovalBlocked(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	// 1. Non-admin cannot specify self as approver when creating approval
	selfCreate := env.doJSON(http.MethodPost, "/api/approvals", userToken, map[string]any{
		"assetId":   "AST-001",
		"type":      "dispose",
		"title":     "Self-approved disposal attempt",
		"applicant": map[string]any{"id": "3", "name": "Employee"},
		"approver": map[string]any{
			"id":   "3",
			"name": "Employee",
		},
	})
	if selfCreate.Code != http.StatusForbidden {
		t.Fatalf("non-admin self-approval create expected 403, got %d: %s", selfCreate.Code, selfCreate.Body.String())
	}

	// 2. Non-admin cannot specify an ineligible regular user (id=4) as approver
	ineligibleCreate := env.doJSON(http.MethodPost, "/api/approvals", userToken, map[string]any{
		"assetId":   "AST-001",
		"type":      "dispose",
		"title":     "Ineligible approver attempt",
		"applicant": map[string]any{"id": "3", "name": "Employee"},
		"approver": map[string]any{
			"id":   "4",
			"name": "Other",
		},
	})
	if ineligibleCreate.Code != http.StatusForbidden {
		t.Fatalf("ineligible approver expected 403, got %d: %s", ineligibleCreate.Code, ineligibleCreate.Body.String())
	}

	// 3. Non-admin CAN specify a configured approver (id=2)
	okCreate := env.doJSON(http.MethodPost, "/api/approvals", userToken, map[string]any{
		"assetId":   "AST-001",
		"type":      "borrow",
		"title":     "Legitimate borrow request",
		"applicant": map[string]any{"id": "3", "name": "Employee"},
		"approver": map[string]any{
			"id":   "2",
			"name": "Approver",
		},
	})
	if okCreate.Code != http.StatusCreated {
		t.Fatalf("legitimate approval expected 201, got %d: %s", okCreate.Code, okCreate.Body.String())
	}
	var created struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(okCreate.Body.Bytes(), &created)

	// 4. Non-admin approver cannot reassign approval back to applicant (id=3)
	reassignBack := env.doJSON(http.MethodPatch, "/api/approvals/"+created.Data.ID+"/approver", approverToken, map[string]any{
		"approver": map[string]any{"id": "3", "name": "Employee"},
	})
	if reassignBack.Code != http.StatusForbidden {
		t.Fatalf("reassign to non-admin applicant expected 403, got %d: %s", reassignBack.Code, reassignBack.Body.String())
	}

	// 5. Even if a DB row has applicant_id == approver_id == "3", non-admin approve/reject is strictly 403
	_, err := env.store.DB.Exec(`UPDATE asset_approval_requests SET approver_id = '3' WHERE id = ?`, created.Data.ID)
	if err != nil {
		t.Fatalf("tamper approver_id: %v", err)
	}
	for _, act := range []string{"approve", "reject"} {
		actRec := env.doJSON(http.MethodPost, "/api/approvals/"+created.Data.ID+"/actions", userToken, map[string]any{
			"action": act,
		})
		if actRec.Code != http.StatusForbidden {
			t.Fatalf("non-admin self %s expected 403, got %d: %s", act, actRec.Code, actRec.Body.String())
		}
	}

	// 6. Regular user with a role becomes eligible as approver for another applicant
	roleRec := env.doJSON(http.MethodPost, "/api/system/roles", adminToken, map[string]any{
		"name":    "Asset Reviewers",
		"scope":   "global",
		"members": []string{"4"},
	})
	if roleRec.Code != http.StatusCreated {
		t.Fatalf("create role expected 201, got %d: %s", roleRec.Code, roleRec.Body.String())
	}
	roleOk := env.doJSON(http.MethodPost, "/api/approvals", userToken, map[string]any{
		"assetId":   "AST-001",
		"type":      "borrow",
		"title":     "Role member approver request",
		"applicant": map[string]any{"id": "3", "name": "Employee"},
		"approver": map[string]any{
			"id":   "4",
			"name": "Other",
		},
	})
	if roleOk.Code != http.StatusCreated {
		t.Fatalf("role member approver expected 201, got %d: %s", roleOk.Code, roleOk.Body.String())
	}
}

func TestP1_ApprovalCancelPreservesApprover(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	createRec := env.doJSON(http.MethodPost, "/api/approvals", userToken, map[string]any{
		"assetId":   "AST-001",
		"type":      "borrow",
		"title":     "Cancel preserves approver",
		"applicant": map[string]any{"id": "3", "name": "Employee"},
		"approver": map[string]any{
			"id":   "2",
			"name": "Approver",
		},
	})
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create approval expected 201, got %d: %s", createRec.Code, createRec.Body.String())
	}
	var created struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(createRec.Body.Bytes(), &created)

	cancelRec := env.doJSON(http.MethodPost, "/api/approvals/"+created.Data.ID+"/actions", userToken, map[string]any{
		"action":  "cancel",
		"comment": "No longer needed",
	})
	if cancelRec.Code != http.StatusOK {
		t.Fatalf("cancel expected 200, got %d: %s", cancelRec.Code, cancelRec.Body.String())
	}
	var cancelled struct {
		Data struct {
			Status       string  `json:"status"`
			ApproverID   *string `json:"approverId"`
			ApproverName *string `json:"approverName"`
		} `json:"data"`
	}
	_ = json.Unmarshal(cancelRec.Body.Bytes(), &cancelled)
	if cancelled.Data.Status != "cancelled" {
		t.Fatalf("expected status=cancelled, got %q", cancelled.Data.Status)
	}
	if cancelled.Data.ApproverID == nil || *cancelled.Data.ApproverID != "2" {
		t.Fatalf("expected approverId preserved as '2', got %v", cancelled.Data.ApproverID)
	}
	if cancelled.Data.ApproverName == nil || *cancelled.Data.ApproverName != "Approver" {
		t.Fatalf("expected approverName preserved as 'Approver', got %v", cancelled.Data.ApproverName)
	}
}

func TestP1_ConsumableInventoryReconcileAndIncompleteGuard(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	invCreate := env.doJSON(http.MethodPost, "/api/consumables/inventory", adminToken, map[string]any{
		"name":  "Reconcile Stock Check",
		"owner": "Admin",
	})
	if invCreate.Code != http.StatusCreated {
		t.Fatalf("create inventory expected 201, got %d: %s", invCreate.Code, invCreate.Body.String())
	}
	var invResp struct {
		Data struct {
			ID      string `json:"id"`
			Entries []struct {
				ID               string `json:"id"`
				ConsumableID     string `json:"consumableId"`
				ExpectedQuantity int    `json:"expectedQuantity"`
				ExpectedReserved int    `json:"expectedReserved"`
			} `json:"entries"`
		} `json:"data"`
	}
	_ = json.Unmarshal(invCreate.Body.Bytes(), &invResp)
	if len(invResp.Data.Entries) < 2 {
		t.Fatalf("expected >= 2 entries, got %d", len(invResp.Data.Entries))
	}

	// 1. Record only the first entry, then attempt to complete -> must return 400
	first := invResp.Data.Entries[0]
	partialUpd := env.doJSON(http.MethodPut, "/api/consumables/inventory/"+invResp.Data.ID, adminToken, map[string]any{
		"status": "completed",
		"entries": []map[string]any{
			{"id": first.ID, "actualQuantity": 2, "actualReserved": 0, "note": "low count"},
		},
	})
	if partialUpd.Code != http.StatusBadRequest {
		t.Fatalf("completing with unrecorded entries expected 400, got %d: %s", partialUpd.Code, partialUpd.Body.String())
	}

	// Verify stock was NOT mutated by failed completion
	cBefore, _ := env.store.GetConsumableByID(first.ConsumableID, false)
	if cBefore.Quantity != first.ExpectedQuantity {
		t.Fatalf("stock should remain %d after failed completion, got %d", first.ExpectedQuantity, cBefore.Quantity)
	}

	// 2. Record ALL entries (first entry drops to 2 -> low-stock variance, others unchanged) and complete
	updates := make([]map[string]any, 0, len(invResp.Data.Entries))
	for i, e := range invResp.Data.Entries {
		aq := e.ExpectedQuantity
		if i == 0 {
			aq = 2 // variance!
		}
		updates = append(updates, map[string]any{
			"id":             e.ID,
			"actualQuantity": aq,
			"actualReserved": e.ExpectedReserved,
			"note":           "verified",
		})
	}
	completeRec := env.doJSON(http.MethodPut, "/api/consumables/inventory/"+invResp.Data.ID, adminToken, map[string]any{
		"status":  "completed",
		"entries": updates,
	})
	if completeRec.Code != http.StatusOK {
		t.Fatalf("complete inventory expected 200, got %d: %s", completeRec.Code, completeRec.Body.String())
	}

	// Verify stock reconciled to actualQuantity=2 and status updated
	cAfter, _ := env.store.GetConsumableByID(first.ConsumableID, false)
	if cAfter.Quantity != 2 {
		t.Fatalf("expected reconciled quantity=2, got %d", cAfter.Quantity)
	}
	if cAfter.SafetyStock >= 2 && cAfter.Status != "low-stock" {
		t.Fatalf("expected low-stock status after drop to 2 (safety=%d), got %q", cAfter.SafetyStock, cAfter.Status)
	}

	// Verify exactly 1 adjust/done operation was created for the variance entry
	ops, _ := env.store.ListOperationsForConsumable(first.ConsumableID)
	adjustCount := 0
	for _, op := range ops {
		if op.Type == "adjust" && op.Status == "done" && op.QuantityDelta == 2-first.ExpectedQuantity {
			adjustCount++
		}
	}
	if adjustCount != 1 {
		t.Fatalf("expected 1 reconcile adjust operation, got %d (ops=%+v)", adjustCount, ops)
	}

	// Verify low-stock alert refreshed
	if cAfter.SafetyStock >= 2 {
		alerts, _ := env.store.ListConsumableAlerts([]string{"open"})
		foundAlert := false
		for _, a := range alerts {
			if a.ConsumableID == first.ConsumableID && a.Level == "low-stock" {
				foundAlert = true
				break
			}
		}
		if !foundAlert {
			t.Fatalf("expected open low-stock alert for %s after inventory reconcile", first.ConsumableID)
		}
	}

	// 3. Idempotent re-completion does NOT duplicate adjust operation
	reComplete := env.doJSON(http.MethodPut, "/api/consumables/inventory/"+invResp.Data.ID, adminToken, map[string]any{
		"status": "completed",
	})
	if reComplete.Code != http.StatusOK {
		t.Fatalf("idempotent re-complete expected 200, got %d: %s", reComplete.Code, reComplete.Body.String())
	}
	opsAfter, _ := env.store.ListOperationsForConsumable(first.ConsumableID)
	adjustCount2 := 0
	for _, op := range opsAfter {
		if op.Type == "adjust" && op.Status == "done" {
			adjustCount2++
		}
	}
	if adjustCount2 != adjustCount {
		t.Fatalf("re-completing duplicated adjust ops: before=%d after=%d", adjustCount, adjustCount2)
	}
}

func TestP1_ConsumableOperationRespectsDBActionConfig(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	consBefore, _ := env.store.GetConsumableByID("CON-001", false)
	if consBefore == nil {
		t.Fatal("expected seeded CON-001")
	}

	// 1. Default outbound requiresApproval=true: even admin passing status='done' MUST stay pending
	op1 := env.doJSON(http.MethodPost, "/api/consumables/CON-001/operations", adminToken, map[string]any{
		"type":          "outbound",
		"actor":         "Admin",
		"quantityDelta": -2,
		"status":        "done",
	})
	if op1.Code != http.StatusCreated {
		t.Fatalf("create outbound op expected 201, got %d: %s", op1.Code, op1.Body.String())
	}
	var op1Resp struct {
		Data struct {
			Status string `json:"status"`
		} `json:"data"`
		Meta struct {
			RequiresApproval bool `json:"requiresApproval"`
		} `json:"meta"`
	}
	_ = json.Unmarshal(op1.Body.Bytes(), &op1Resp)
	if !op1Resp.Meta.RequiresApproval || op1Resp.Data.Status != "pending" {
		t.Fatalf("expected requiresApproval=true and status=pending, got %+v", op1Resp)
	}
	consMid, _ := env.store.GetConsumableByID("CON-001", false)
	if consMid.Quantity != consBefore.Quantity {
		t.Fatalf("stock should not change while pending: before=%d mid=%d", consBefore.Quantity, consMid.Quantity)
	}

	// 2. Disable approval for outbound in DB -> admin records directly as done, non-admin gets 403
	cfgOff := env.doJSON(http.MethodPut, "/api/config/approvals/outbound", adminToken, map[string]any{
		"requiresApproval":    false,
		"defaultApproverType": "none",
		"defaultApproverRefs": []string{},
		"allowOverride":       true,
	})
	if cfgOff.Code != http.StatusOK {
		t.Fatalf("update outbound config expected 200, got %d: %s", cfgOff.Code, cfgOff.Body.String())
	}

	nonAdminDirect := env.doJSON(http.MethodPost, "/api/consumables/CON-001/operations", userToken, map[string]any{
		"type":          "outbound",
		"actor":         "Employee",
		"quantityDelta": -1,
	})
	if nonAdminDirect.Code != http.StatusForbidden {
		t.Fatalf("non-admin direct outbound when requiresApproval=false expected 403, got %d", nonAdminDirect.Code)
	}

	adminDirect := env.doJSON(http.MethodPost, "/api/consumables/CON-001/operations", adminToken, map[string]any{
		"type":          "outbound",
		"actor":         "Admin",
		"quantityDelta": -3,
	})
	if adminDirect.Code != http.StatusCreated {
		t.Fatalf("admin direct outbound expected 201, got %d: %s", adminDirect.Code, adminDirect.Body.String())
	}
	var op2Resp struct {
		Data struct {
			Status string `json:"status"`
		} `json:"data"`
		Meta struct {
			RequiresApproval bool `json:"requiresApproval"`
		} `json:"meta"`
	}
	_ = json.Unmarshal(adminDirect.Body.Bytes(), &op2Resp)
	if op2Resp.Meta.RequiresApproval || op2Resp.Data.Status != "done" {
		t.Fatalf("expected requiresApproval=false and status=done, got %+v", op2Resp)
	}
	consAfter, _ := env.store.GetConsumableByID("CON-001", false)
	if consAfter.Quantity != consBefore.Quantity-3 {
		t.Fatalf("expected stock=%d, got %d", consBefore.Quantity-3, consAfter.Quantity)
	}
}

func TestP2_ImportRowNumbersCategoryCheckAndConcurrentRestore(t *testing.T) {
	env := newTestEnv(t, false)
	defer env.cleanup()

	// P2-2: Create & update consumable with nonexistent category returns friendly 400
	badCatCreate := env.doJSON(http.MethodPost, "/api/consumables", adminToken, map[string]any{
		"name":        "Bad Cat Item",
		"category":    "NON_EXISTENT_CAT",
		"companyCode": "HITOSEA",
		"quantity":    10,
		"unit":        "pcs",
		"keeper":      "Admin",
		"location":    "HQ",
		"safetyStock": 2,
	})
	if badCatCreate.Code != http.StatusBadRequest || !strings.Contains(badCatCreate.Body.String(), "耗材类别不存在") {
		t.Fatalf("create bad category expected 400 friendly error, got %d: %s", badCatCreate.Code, badCatCreate.Body.String())
	}
	badCatUpd := env.doJSON(http.MethodPut, "/api/consumables/CON-001", adminToken, map[string]any{
		"name":        "Bad Cat Update",
		"category":    "NON_EXISTENT_CAT",
		"companyCode": "HITOSEA",
		"quantity":    10,
		"unit":        "pcs",
		"keeper":      "Admin",
		"location":    "HQ",
		"safetyStock": 2,
	})
	if badCatUpd.Code != http.StatusBadRequest || !strings.Contains(badCatUpd.Body.String(), "耗材类别不存在") {
		t.Fatalf("update bad category expected 400 friendly error, got %d: %s", badCatUpd.Code, badCatUpd.Body.String())
	}

	// P2-1: Asset import with parse error (row 2), valid row (row 3), bad category (row 4), bad company (row 5)
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	assetRows := [][]any{
		{"name", "assetNo", "specModel", "companyCode", "category", "status", "owner", "location", "purchaseDate"},
		{"Bad Date Asset", "BAD-001", "", "HITOSEA", "Laptop", "idle", "A", "HQ", "not-a-date"},   // row 2: parse error
		{"Good Asset", "GOOD-001", "", "HITOSEA", "Laptop", "idle", "A", "HQ", "2026-01-10"},       // row 3: valid
		{"Bad Cat Asset", "BAD-002", "", "HITOSEA", "NoSuchCat", "idle", "A", "HQ", "2026-01-10"},  // row 4: business error
		{"Bad Comp Asset", "BAD-003", "", "NO_COMP", "Laptop", "idle", "A", "HQ", "2026-01-10"},    // row 5: business error
	}
	for rIdx, row := range assetRows {
		for cIdx, val := range row {
			cell, _ := excelize.CoordinatesToCellName(cIdx+1, rIdx+1)
			_ = f.SetCellValue(sheet, cell, val)
		}
	}
	var buf bytes.Buffer
	_ = f.Write(&buf)
	_ = f.Close()

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	part, _ := mw.CreateFormFile("file", "mixed.xlsx")
	_, _ = part.Write(buf.Bytes())
	_ = mw.WriteField("allOrNothing", "0")
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/assets/import", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+adminToken)
	rec := httptest.NewRecorder()
	env.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("mixed asset import expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var impResp struct {
		Data struct {
			Imported int      `json:"imported"`
			Skipped  int      `json:"skipped"`
			Errors   []string `json:"errors"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &impResp)
	if impResp.Data.Imported != 1 || impResp.Data.Skipped != 3 {
		t.Fatalf("expected imported=1 skipped=3, got %+v", impResp.Data)
	}
	joined := strings.Join(impResp.Data.Errors, "\n")
	for _, want := range []string{"第 2 行：", "第 4 行：", "第 5 行："} {
		if !strings.Contains(joined, want) {
			t.Fatalf("expected error to contain %q, got:\n%s", want, joined)
		}
	}

	// P2-1 (consumables): row 2 invalid quantity, row 3 valid, row 4 nonexistent category
	cf := excelize.NewFile()
	cSheet := cf.GetSheetName(0)
	cRows := [][]any{
		{"name", "consumableNo", "companyCode", "category", "quantity", "unit", "keeper", "location", "safetyStock"},
		{"Bad Qty", "CB-1", "HITOSEA", "OfficeSupplies", "-5", "pcs", "A", "HQ", "1"},   // row 2: parse error
		{"Good Cons", "CG-1", "HITOSEA", "OfficeSupplies", "15", "pcs", "A", "HQ", "2"}, // row 3: valid
		{"Bad Cat", "CB-2", "HITOSEA", "NO_SUCH_CAT", "10", "pcs", "A", "HQ", "1"},      // row 4: business error
	}
	for rIdx, row := range cRows {
		for cIdx, val := range row {
			cell, _ := excelize.CoordinatesToCellName(cIdx+1, rIdx+1)
			_ = cf.SetCellValue(cSheet, cell, val)
		}
	}
	var cBuf bytes.Buffer
	_ = cf.Write(&cBuf)
	_ = cf.Close()

	var cBody bytes.Buffer
	cmw := multipart.NewWriter(&cBody)
	cPart, _ := cmw.CreateFormFile("file", "mixed-cons.xlsx")
	_, _ = cPart.Write(cBuf.Bytes())
	_ = cmw.WriteField("allOrNothing", "0")
	_ = cmw.Close()

	cReq := httptest.NewRequest(http.MethodPost, "/api/consumables/import", &cBody)
	cReq.Header.Set("Content-Type", cmw.FormDataContentType())
	cReq.Header.Set("Authorization", "Bearer "+adminToken)
	cRec := httptest.NewRecorder()
	env.srv.ServeHTTP(cRec, cReq)
	if cRec.Code != http.StatusOK {
		t.Fatalf("mixed consumable import expected 200, got %d: %s", cRec.Code, cRec.Body.String())
	}
	var cImpResp struct {
		Data struct {
			Imported int      `json:"imported"`
			Skipped  int      `json:"skipped"`
			Errors   []string `json:"errors"`
		} `json:"data"`
	}
	_ = json.Unmarshal(cRec.Body.Bytes(), &cImpResp)
	if cImpResp.Data.Imported != 1 || cImpResp.Data.Skipped != 2 {
		t.Fatalf("expected consumable imported=1 skipped=2, got %+v", cImpResp.Data)
	}
	cJoined := strings.Join(cImpResp.Data.Errors, "\n")
	for _, want := range []string{"第 2 行：", "第 4 行："} {
		if !strings.Contains(cJoined, want) {
			t.Fatalf("expected consumable import error to contain %q, got:\n%s", want, cJoined)
		}
	}

	// P2-5: Concurrent backup restores serialized cleanly via mutex + dedicated conn
	bkRec := env.doJSON(http.MethodPost, "/api/system/backups", adminToken, map[string]any{"note": "concurrent-test"})
	if bkRec.Code != http.StatusCreated {
		t.Fatalf("create backup expected 201, got %d", bkRec.Code)
	}
	var bkResp struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(bkRec.Body.Bytes(), &bkResp)

	var wg sync.WaitGroup
	errs := make(chan error, 3)
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := env.store.RestoreBackup(bkResp.Data.ID, "Admin"); err != nil {
				errs <- err
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("concurrent RestoreBackup failed: %v", err)
	}
}
