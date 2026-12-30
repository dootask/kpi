package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/dootask/analytics/internal/auth"
	"github.com/dootask/analytics/internal/config"
	"github.com/dootask/analytics/internal/db"
	"github.com/dootask/analytics/internal/httpapi"
	"github.com/dootask/analytics/internal/model"
	"github.com/dootask/analytics/internal/repo"
)

func setupTestServer(t *testing.T, withSeed bool) (http.Handler, *repo.Store) {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	store := repo.New(conn)
	if withSeed {
		if err := store.SeedIfEmpty(); err != nil {
			t.Fatalf("seed db: %v", err)
		}
	}

	cfg := &config.Config{
		Port:      "3000",
		StaticDir: t.TempDir(),
		Version:   "0.1.0",
	}
	authenticator := auth.NewAuthenticator(cfg, func(_ context.Context, token string) (*model.User, error) {
		if token == "admin-token" {
			return &model.User{ID: 1, Nickname: "Admin", DepartmentIDs: []int{}, IsSystemAdmin: true, IsAdmin: true}, nil
		}
		return nil, nil
	})
	return httpapi.NewServer(cfg, store, authenticator), store
}

func TestBlockingCase_ConsentFalseNoPersistentIDAndNoRetention(t *testing.T) {
	_, store := setupTestServer(t, false)
	admin := &model.User{ID: 1, Nickname: "Admin", IsAdmin: true}

	// 1. consent_required site
	siteReq, err := store.CreateSite(repo.SiteInput{
		Name:            "Shop",
		Slug:            "shop-req",
		ConsentMode:     "consent_required",
		DomainAllowlist: []string{"shop.example.com"},
		PathRules:       []model.PathRule{{Pattern: `^/orders/[0-9]+$`, Template: "/orders/:id"}},
		PropAllowlist:   []string{"category"},
	}, admin)
	if err != nil {
		t.Fatalf("create site: %v", err)
	}

	normalUA := "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36"
	res, err := store.IngestEvent(model.IngestPayload{
		SiteKey:      siteReq.SiteKey,
		EventID:      "ev-noconsent-1",
		EventName:    "page_view",
		VisitorToken: "raw-visitor-abc",
		Consent:      false,
		URL:          "https://shop.example.com/orders/12345?secret=xyz",
	}, normalUA, "shop.example.com", time.Now().UTC())
	if err != nil {
		t.Fatalf("ingest: %v", err)
	}
	if res.Stored {
		t.Fatalf("expected consent=false under consent_required NOT to be stored")
	}
	recent, _ := store.ListRecentEvents(siteReq.ID, "", "", "", 20)
	if len(recent) != 0 {
		t.Fatalf("expected 0 events persisted when consent=false, got %d", len(recent))
	}
	coh, _ := store.GetCohort(siteReq.ID, "", "", false)
	if coh.ConsentedVisitors != 0 || coh.RetentionAvailable {
		t.Fatalf("expected consent=false visitor NOT to enter retention, got %+v", coh)
	}

	// 2. anonymous_pv site: records aggregate PV only, ZERO persistent visitor ID, ZERO cohort retention
	siteAnon, err := store.CreateSite(repo.SiteInput{
		Name:        "Docs",
		Slug:        "docs-anon",
		ConsentMode: "anonymous_pv",
	}, admin)
	if err != nil {
		t.Fatalf("create anon site: %v", err)
	}
	resAnon, err := store.IngestEvent(model.IngestPayload{
		SiteKey:      siteAnon.SiteKey,
		EventID:      "ev-anon-1",
		EventName:    "page_view",
		VisitorToken: "should-not-be-stored",
		Consent:      false,
		Path:         "/docs/intro",
	}, normalUA, "docs.example.com", time.Now().UTC())
	if err != nil {
		t.Fatalf("ingest anon: %v", err)
	}
	if !resAnon.Stored || resAnon.ConsentApplied != "anonymous_pv_only" || resAnon.SessionID != "" {
		t.Fatalf("expected anonymous_pv_only with no session, got %+v", resAnon)
	}
	evAnon, _ := store.ListRecentEvents(siteAnon.ID, "", "", "", 20)
	if len(evAnon) != 0 {
		t.Fatalf("expected 0 raw visitor events stored for anonymous_pv, got %d", len(evAnon))
	}
	cohAnon, _ := store.GetCohort(siteAnon.ID, "", "", false)
	if cohAnon.RetentionAvailable || cohAnon.ConsentedVisitors != 0 || cohAnon.AnonPageviews != 1 {
		t.Fatalf("expected anonymous_pv to stay out of retention with AnonPageviews=1, got %+v", cohAnon)
	}
}

func TestBlockingCase_PrivacyStrippingAndBotFilterAndDedup(t *testing.T) {
	srv, store := setupTestServer(t, false)
	admin := &model.User{ID: 1, Nickname: "Admin", IsAdmin: true}
	site, err := store.CreateSite(repo.SiteInput{
		Name:            "Privacy Shop",
		Slug:            "privacy-shop",
		ConsentMode:     "consent_required",
		DomainAllowlist: []string{"shop.example.com"},
		PathRules:       []model.PathRule{{Pattern: `^/orders/[0-9]+$`, Template: "/orders/:id"}},
		UTMAllowlist:    []string{"utm_source"},
		PropAllowlist:   []string{"category"},
	}, admin)
	if err != nil {
		t.Fatalf("create site: %v", err)
	}

	// 1. Send event with IP, raw query string, form values, and non-whitelisted prop
	body := map[string]any{
		"siteKey":      site.SiteKey,
		"eventId":      "ev-priv-001",
		"eventName":    "order_paid",
		"visitorToken": "vis-001",
		"consent":      true,
		"url":          "https://shop.example.com/orders/778899?utm_source=newsletter&password=leaked_pwd&phone=13800138000",
		"referrer":     "https://search.example.com/find?q=sensitive_query",
		"ip":           "203.0.113.42",
		"query":        "password=leaked_pwd",
		"formValues":   map[string]string{"card": "4111-1111"},
		"props": map[string]any{
			"category":    "gadgets",
			"email":       "secret@example.com",
			"unlistedKey": "should_drop",
		},
	}
	raw, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/collect/v1/events", bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "https://shop.example.com")
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// Send exact same eventId again -> deduplicated!
	reqDup := httptest.NewRequest(http.MethodPost, "/collect/v1/events", bytes.NewReader(raw))
	reqDup.Header.Set("Content-Type", "application/json")
	reqDup.Header.Set("Origin", "https://shop.example.com")
	reqDup.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36")
	recDup := httptest.NewRecorder()
	srv.ServeHTTP(recDup, reqDup)
	var dupRes model.IngestResult
	_ = json.Unmarshal(recDup.Body.Bytes(), &dupRes)
	if !dupRes.Deduplicated || dupRes.Stored {
		t.Fatalf("expected duplicate event to be deduplicated, got %+v", dupRes)
	}

	// Verify DB record has ZERO IP, ZERO raw query, ZERO form values, ZERO unlisted props
	recent, _ := store.ListRecentEvents(site.ID, "", "", "", 10)
	if len(recent) != 1 {
		t.Fatalf("expected exactly 1 stored event after dedup, got %d", len(recent))
	}
	evJSON, _ := json.Marshal(recent[0])
	evStr := string(evJSON)
	for _, forbidden := range []string{"203.0.113.42", "leaked_pwd", "13800138000", "4111-1111", "secret@example.com", "should_drop", "sensitive_query", "778899"} {
		if strings.Contains(evStr, forbidden) {
			t.Fatalf("persisted event leaked forbidden value %q: %s", forbidden, evStr)
		}
	}
	if recent[0].PathTemplate != "/orders/:id" || recent[0].ReferrerHost != "search.example.com" || recent[0].UTMSource != "newsletter" || recent[0].Props["category"] != "gadgets" {
		t.Fatalf("unexpected sanitized event fields: %+v", recent[0])
	}

	// 2. Bot UA must be filtered and counted in ingest_filter_stats
	botBody, _ := json.Marshal(map[string]any{
		"siteKey":      site.SiteKey,
		"eventId":      "ev-bot-001",
		"eventName":    "page_view",
		"visitorToken": "bot-vis",
		"consent":      true,
		"url":          "https://shop.example.com/",
	})
	reqBot := httptest.NewRequest(http.MethodPost, "/collect/v1/events", bytes.NewReader(botBody))
	reqBot.Header.Set("Origin", "https://shop.example.com")
	reqBot.Header.Set("User-Agent", "Mozilla/5.0 (compatible; Googlebot/2.1)")
	recBot := httptest.NewRecorder()
	srv.ServeHTTP(recBot, reqBot)
	var botRes model.IngestResult
	_ = json.Unmarshal(recBot.Body.Bytes(), &botRes)
	if !botRes.Filtered || botRes.FilterReason != "bot_ua" || botRes.Stored {
		t.Fatalf("expected bot UA filtered, got %+v", botRes)
	}
	health, _ := store.GetIngestHealth(site.ID, "", "")
	if health.TotalBotFiltered != 1 || health.TotalDedup != 1 {
		t.Fatalf("expected botFiltered=1 and dedup=1, got %+v", health)
	}
}

func TestBlockingCase_SmallSampleSuppressionInShareAndCSVExport(t *testing.T) {
	srv, store := setupTestServer(t, true) // seeded with partner-beta.example.com (< 10 sessions)

	// Create frozen share report
	grant, err := store.CreateReportGrant("site_order_mall", repo.CreateShareInput{
		Title:         "K-Anonymity Test Report",
		FunnelID:      "fn_order_checkout",
		IncludeCohort: true,
		ExpiresInDays: 7,
	}, &model.User{ID: 1, Nickname: "Admin"})
	if err != nil {
		t.Fatalf("create share: %v", err)
	}

	// 1. Public share JSON must hide small-sample channel (< 10 sessions)
	req := httptest.NewRequest(http.MethodGet, "/api/public/shares/"+grant.ShareToken, nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 public share, got %d: %s", rec.Code, rec.Body.String())
	}
	var pubGrant model.ReportGrant
	if err := json.Unmarshal(rec.Body.Bytes(), &pubGrant); err != nil {
		t.Fatalf("decode share: %v", err)
	}
	foundSmall := false
	for _, ch := range pubGrant.Snapshot.Channels {
		if ch.Key == "partner-beta.example.com" {
			foundSmall = true
			if !ch.Suppressed || ch.Sessions != nil || ch.Pageviews != nil || ch.Visitors != nil {
				t.Fatalf("expected small-sample channel partner-beta.example.com to be suppressed, got %+v", ch)
			}
		}
	}
	if !foundSmall {
		t.Fatalf("expected partner-beta.example.com channel in snapshot to test suppression")
	}

	// 2. Public CSV export must ALSO mask small-sample channel (< 10)
	reqCSV := httptest.NewRequest(http.MethodGet, "/api/public/shares/"+grant.ShareToken+"/export.csv", nil)
	recCSV := httptest.NewRecorder()
	srv.ServeHTTP(recCSV, reqCSV)
	if recCSV.Code != http.StatusOK {
		t.Fatalf("expected 200 CSV export, got %d", recCSV.Code)
	}
	csvBody := recCSV.Body.String()
	if !strings.Contains(csvBody, "partner-beta.example.com") || !strings.Contains(csvBody, "< 10 (suppressed)") {
		t.Fatalf("expected suppressed marker for partner-beta.example.com in CSV:\n%s", csvBody)
	}

	// 3. Authenticated default channels CSV export also protects small samples by default
	reqAuthCSV := httptest.NewRequest(http.MethodGet, "/api/sites/site_order_mall/export/channels.csv", nil)
	reqAuthCSV.Header.Set("Authorization", "Bearer admin-token")
	recAuthCSV := httptest.NewRecorder()
	srv.ServeHTTP(recAuthCSV, reqAuthCSV)
	if recAuthCSV.Code != http.StatusOK || !strings.Contains(recAuthCSV.Body.String(), "< 10 (suppressed)") {
		t.Fatalf("expected authenticated protected CSV to mask <10 rows, got code=%d body=%s", recAuthCSV.Code, recAuthCSV.Body.String())
	}

	// 4. Revoke share -> unified neutral 404
	if err := store.RevokeReportGrant("site_order_mall", grant.ID, &model.User{ID: 1, Nickname: "Admin"}); err != nil {
		t.Fatalf("revoke: %v", err)
	}
	reqRevoked := httptest.NewRequest(http.MethodGet, "/api/public/shares/"+grant.ShareToken, nil)
	recRevoked := httptest.NewRecorder()
	srv.ServeHTTP(recRevoked, reqRevoked)
	if recRevoked.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after revocation, got %d", recRevoked.Code)
	}
}

func TestBlockingCase_HistoricalImportExcludedFromFunnelAndCohort(t *testing.T) {
	_, store := setupTestServer(t, false)
	admin := &model.User{ID: 1, Nickname: "Admin", IsAdmin: true}
	site, err := store.CreateSite(repo.SiteInput{
		Name:        "Legacy Site",
		Slug:        "legacy-site",
		ConsentMode: "consent_required",
	}, admin)
	if err != nil {
		t.Fatalf("create site: %v", err)
	}
	fn, err := store.CreateFunnel(site.ID, model.FunnelSpec{
		Name: "Checkout",
		Steps: []model.FunnelStepSpec{
			{EventName: "page_view", Label: "Visit"},
			{EventName: "order_paid", Label: "Paid"},
		},
	}, admin)
	if err != nil {
		t.Fatalf("create funnel: %v", err)
	}

	csvData := "day,channel,device_type,path_template,pageviews,sessions,visitors,goal_conversions\n" +
		"2026-04-01,direct,desktop,/,500,200,180,45\n" +
		"2026-04-02,search.example.com,mobile,/,420,160,140,30\n"
	run, err := store.ImportHistoricalCSV(site.ID, "hist.csv", csvData, false, admin)
	if err != nil || run.RowsImported != 2 {
		t.Fatalf("import historical CSV failed: run=%+v err=%v", run, err)
	}

	// Summary shows historical band separately, while live totals remain 0
	sum, err := store.GetSiteSummary(site.ID, "2026-04-01", "2026-04-02", false)
	if err != nil {
		t.Fatalf("summary: %v", err)
	}
	if !sum.HistoricalSummary.Available || sum.HistoricalSummary.TotalSessions != 360 {
		t.Fatalf("expected historical summary sessions=360, got %+v", sum.HistoricalSummary)
	}
	if sum.Sessions.Current != 0 {
		t.Fatalf("expected live sessions=0 (isolated from historical), got %v", sum.Sessions.Current)
	}

	// Funnel MUST NOT infer anything from historical rollups
	fRes, err := store.RunFunnel(*fn, "2026-04-01", "2026-04-02", false)
	if err != nil {
		t.Fatalf("run funnel: %v", err)
	}
	if fRes.EnteredSessions == nil || *fRes.EnteredSessions != 0 {
		t.Fatalf("historical rollups leaked into funnel! got EnteredSessions=%v", fRes.EnteredSessions)
	}

	// Cohort retention MUST NOT include historical rollups
	cRes, err := store.GetCohort(site.ID, "2026-04-01", "2026-04-02", false)
	if err != nil {
		t.Fatalf("get cohort: %v", err)
	}
	if cRes.RetentionAvailable || cRes.ConsentedVisitors != 0 {
		t.Fatalf("historical rollups leaked into cohort retention! got %+v", cRes)
	}
}

func TestRightToErasureAndSDK(t *testing.T) {
	srv, store := setupTestServer(t, false)
	admin := &model.User{ID: 1, Nickname: "Admin", IsAdmin: true}
	site, _ := store.CreateSite(repo.SiteInput{Name: "Erase Test", Slug: "erase-test"}, admin)

	ua := "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36"
	_, err := store.IngestEvent(model.IngestPayload{
		SiteKey:      site.SiteKey,
		EventID:      "er-1",
		EventName:    "page_view",
		VisitorToken: "erase-me-token",
		Consent:      true,
		Path:         "/pricing",
	}, ua, "shop.example.com", time.Now().UTC())
	if err != nil {
		t.Fatalf("ingest: %v", err)
	}

	job, err := store.EraseVisitorData(site.ID, "erase-me-token", admin)
	if err != nil {
		t.Fatalf("erasure: %v", err)
	}
	if job.DeletedEvents != 1 || job.DeletedSessions != 1 {
		t.Fatalf("expected 1 deleted event and 1 deleted session, got %+v", job)
	}
	sum, _ := store.GetSiteSummary(site.ID, "", "", false)
	if sum.Sessions.Current != 0 || sum.Pageviews.Current != 0 {
		t.Fatalf("expected re-aggregated live totals=0 after erasure, got pv=%v sess=%v", sum.Pageviews.Current, sum.Sessions.Current)
	}

	// Verify /sdk/pa.js serves valid JS
	reqSDK := httptest.NewRequest(http.MethodGet, "/sdk/pa.js", nil)
	recSDK := httptest.NewRecorder()
	srv.ServeHTTP(recSDK, reqSDK)
	if recSDK.Code != http.StatusOK || !strings.Contains(recSDK.Body.String(), "sendBeacon") {
		t.Fatalf("expected /sdk/pa.js to serve SDK script, code=%d", recSDK.Code)
	}
}
