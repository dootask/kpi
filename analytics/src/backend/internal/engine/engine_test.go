package engine

import (
	"strings"
	"testing"
	"time"

	"github.com/dootask/analytics/internal/model"
)

func makeEvent(id, visitorID, name string, ts time.Time) model.EventRecord {
	return model.EventRecord{
		ID:           id,
		SiteID:       "site_1",
		EventID:      id,
		EventName:    name,
		VisitorID:    visitorID,
		Consent:      true,
		PathTemplate: "/",
		ReferrerHost: "direct",
		DeviceType:   "desktop",
		OccurredAt:   ts.UTC().Format(time.RFC3339),
		OccurredDay:  ts.UTC().Format("2006-01-02"),
	}
}

func TestOrderedFunnel_AABC_CountsOnce(t *testing.T) {
	base := time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC)
	evs := []model.EventRecord{
		makeEvent("e1", "v1", "A", base),
		makeEvent("e2", "v1", "A", base.Add(1*time.Minute)),
		makeEvent("e3", "v1", "B", base.Add(3*time.Minute)),
		makeEvent("e4", "v1", "C", base.Add(5*time.Minute)),
	}
	sessions, evSess := BuildVisitorSessions("site_1", "v1", "UTC", evs, nil)
	if len(sessions) != 1 {
		t.Fatalf("expected 1 session, got %d", len(sessions))
	}
	for i := range evs {
		evs[i].SessionID = evSess[evs[i].ID]
	}

	spec := model.FunnelSpec{
		ID: "f1", SiteID: "site_1", Name: "ABC",
		Steps: []model.FunnelStepSpec{
			{EventName: "A", Label: "Step A"},
			{EventName: "B", Label: "Step B"},
			{EventName: "C", Label: "Step C"},
		},
	}
	res := EvaluateOrderedFunnel(spec, evs, "2026-05-01", "2026-05-01", false)
	if res.EnteredSessions == nil || *res.EnteredSessions != 1 {
		t.Fatalf("expected EnteredSessions=1, got %v", res.EnteredSessions)
	}
	if res.CompletedSessions == nil || *res.CompletedSessions != 1 {
		t.Fatalf("expected CompletedSessions=1 (A->A->B->C counts once), got %v", res.CompletedSessions)
	}
	for idx, step := range res.Steps {
		if step.Sessions == nil || *step.Sessions != 1 {
			t.Fatalf("step %d expected count=1, got %v", idx, step.Sessions)
		}
	}
}

func TestOrderedFunnel_BAC_OutOfOrderDoesNotComplete(t *testing.T) {
	base := time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC)
	evs := []model.EventRecord{
		makeEvent("e1", "v1", "B", base),
		makeEvent("e2", "v1", "A", base.Add(1*time.Minute)),
		makeEvent("e3", "v1", "C", base.Add(2*time.Minute)),
	}
	sessions, evSess := BuildVisitorSessions("site_1", "v1", "UTC", evs, nil)
	if len(sessions) != 1 {
		t.Fatalf("expected 1 session, got %d", len(sessions))
	}
	for i := range evs {
		evs[i].SessionID = evSess[evs[i].ID]
	}

	spec := model.FunnelSpec{
		ID: "f1", SiteID: "site_1", Name: "ABC",
		Steps: []model.FunnelStepSpec{
			{EventName: "A", Label: "Step A"},
			{EventName: "B", Label: "Step B"},
			{EventName: "C", Label: "Step C"},
		},
	}
	res := EvaluateOrderedFunnel(spec, evs, "2026-05-01", "2026-05-01", false)
	if *res.EnteredSessions != 1 {
		t.Fatalf("expected EnteredSessions=1, got %d", *res.EnteredSessions)
	}
	if *res.CompletedSessions != 0 {
		t.Fatalf("expected CompletedSessions=0 for B->A->C, got %d", *res.CompletedSessions)
	}
	if *res.Steps[0].Sessions != 1 || *res.Steps[1].Sessions != 0 || *res.Steps[2].Sessions != 0 {
		t.Fatalf("unexpected step counts: [%d, %d, %d]", *res.Steps[0].Sessions, *res.Steps[1].Sessions, *res.Steps[2].Sessions)
	}
}

func TestOrderedFunnel_SessionSplit30Min_CannotChainAcrossSessions(t *testing.T) {
	base := time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC)
	evs := []model.EventRecord{
		makeEvent("e1", "v1", "A", base),
		makeEvent("e2", "v1", "B", base.Add(35*time.Minute)), // > 30 minutes later -> new session!
		makeEvent("e3", "v1", "C", base.Add(36*time.Minute)),
	}
	sessions, evSess := BuildVisitorSessions("site_1", "v1", "UTC", evs, nil)
	if len(sessions) != 2 {
		t.Fatalf("expected 2 sessions split by >30min idle gap, got %d", len(sessions))
	}
	for i := range evs {
		evs[i].SessionID = evSess[evs[i].ID]
	}
	if evs[0].SessionID == evs[1].SessionID {
		t.Fatalf("expected e1 and e2 to have different session IDs")
	}

	spec := model.FunnelSpec{
		ID: "f1", SiteID: "site_1", Name: "ABC",
		Steps: []model.FunnelStepSpec{
			{EventName: "A", Label: "Step A"},
			{EventName: "B", Label: "Step B"},
			{EventName: "C", Label: "Step C"},
		},
	}
	res := EvaluateOrderedFunnel(spec, evs, "2026-05-01", "2026-05-01", false)
	if *res.EnteredSessions != 1 {
		t.Fatalf("expected EnteredSessions=1, got %d", *res.EnteredSessions)
	}
	if *res.CompletedSessions != 0 {
		t.Fatalf("expected CompletedSessions=0 across split sessions, got %d", *res.CompletedSessions)
	}
}

func TestCohorts_FourCellStatesAndAnonymousUnavailable(t *testing.T) {
	site := model.Site{ID: "s1", Name: "Mall", ConsentMode: "consent_required"}
	day1 := time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC)
	day2 := day1.AddDate(0, 0, 1) // empty cohort day
	day3 := day1.AddDate(0, 0, 2) // small cohort (<10 -> suppressed)

	evs := make([]model.EventRecord, 0)
	// Day 1: 12 consented visitors; none return on Day+2 (explicit 0% value)
	for i := 0; i < 12; i++ {
		vid := HashVisitorID("s1", "d1-"+string(rune('a'+i)))
		evs = append(evs, makeEvent("d1-"+string(rune('a'+i)), vid, "page_view", day1))
		if i < 10 {
			// 10 return on Day+1 -> valid non-suppressed value!
			evs = append(evs, makeEvent("d1r-"+string(rune('a'+i)), vid, "page_view", day2))
		}
	}
	// Day 3: 4 visitors (< 10 -> suppressed under k-anonymity)
	for i := 0; i < 4; i++ {
		vid := HashVisitorID("s1", "d3-"+string(rune('a'+i)))
		evs = append(evs, makeEvent("d3-"+string(rune('a'+i)), vid, "page_view", day3))
	}

	// Reference date is 2026-05-03 (Day 3), so Day 1 offset +3 (2026-05-04) is "unobserved"!
	coh := ComputeCohorts(site, evs, 0, "2026-05-01", "2026-05-03", "2026-05-03", true)
	if !coh.RetentionAvailable {
		t.Fatalf("expected retention available")
	}
	if len(coh.Rows) != 3 {
		t.Fatalf("expected 3 cohort rows, got %d", len(coh.Rows))
	}
	// Row 0 (2026-05-01): offset 0 = value 100%, offset 1 = value 83.3%, offset 2 = value 0.0%, offset 3 = unobserved
	if coh.Rows[0].Cells[1].State != "value" || coh.Rows[0].Cells[1].Retained == nil || *coh.Rows[0].Cells[1].Retained != 10 {
		t.Fatalf("expected Day1 offset 1 to be value(10), got %+v", coh.Rows[0].Cells[1])
	}
	if coh.Rows[0].Cells[2].State != "value" || coh.Rows[0].Cells[2].Rate == nil || *coh.Rows[0].Cells[2].Rate != 0 {
		t.Fatalf("expected Day1 offset 2 to be explicit value 0%%, got %+v", coh.Rows[0].Cells[2])
	}
	if coh.Rows[0].Cells[3].State != "unobserved" {
		t.Fatalf("expected Day1 offset 3 to be unobserved, got %s", coh.Rows[0].Cells[3].State)
	}
	// Row 1 (2026-05-02): empty
	if !coh.Rows[1].Empty || coh.Rows[1].Cells[0].State != "empty" {
		t.Fatalf("expected Day2 to be empty state, got %+v", coh.Rows[1])
	}
	// Row 2 (2026-05-03): suppressed (<10)
	if !coh.Rows[2].Suppressed || coh.Rows[2].CohortSize != nil || coh.Rows[2].Cells[0].State != "suppressed" {
		t.Fatalf("expected Day3 to be suppressed state, got %+v", coh.Rows[2])
	}

	// Anonymous PV site without persistent ID -> RetentionAvailable == false
	anonSite := model.Site{ID: "s2", Name: "Docs", ConsentMode: "anonymous_pv"}
	anonCoh := ComputeCohorts(anonSite, nil, 150, "2026-05-01", "2026-05-03", "2026-05-03", true)
	if anonCoh.RetentionAvailable || anonCoh.UnavailableReason != "anonymous_pv_no_persistent_id" {
		t.Fatalf("expected anonymous_pv retention unavailable, got %+v", anonCoh)
	}
}

func TestPrivacySanitizationAndBotFilter(t *testing.T) {
	if !IsBotUA("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)") {
		t.Fatalf("expected Googlebot to be detected")
	}
	if IsBotUA("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36") {
		t.Fatalf("expected normal Chrome UA not to be flagged as bot")
	}

	rules := []model.PathRule{{Pattern: `^/orders/[0-9]+$`, Template: "/orders/:id"}}
	tpl, utms, hadQuery := TemplatizePath("https://shop.example.com/orders/98765?utm_source=spring&token=secret123&email=a@b.com", "", rules, []string{"utm_source"})
	if tpl != "/orders/:id" {
		t.Fatalf("expected /orders/:id, got %s", tpl)
	}
	if !hadQuery {
		t.Fatalf("expected hadRawQuery=true")
	}
	if utms["utm_source"] != "spring" || utms["token"] != "" {
		t.Fatalf("unexpected extracted UTMs: %+v", utms)
	}

	refHost := ExtractReferrerHost("https://search.example.com/results?q=private+query&user=alice", []string{"shop.example.com"})
	if refHost != "search.example.com" {
		t.Fatalf("expected host only search.example.com, got %s", refHost)
	}

	san, dropped, stripped := SanitizeProps(map[string]any{
		"category":   "books",
		"ip":         "10.0.0.5",
		"email":      "test@example.com",
		"secret_tag": "not-whitelisted",
	}, []string{"category"}, 5)
	if san["category"] != "books" || len(san) != 1 {
		t.Fatalf("unexpected sanitized props: %+v", san)
	}
	if len(dropped) != 1 || dropped[0] != "secret_tag" {
		t.Fatalf("expected secret_tag dropped, got %+v", dropped)
	}
	if len(stripped) != 2 {
		t.Fatalf("expected 2 stripped privacy keys (email, ip), got %+v", stripped)
	}

	if got := SanitizeCSVCell("=SUM(A1:A5)"); !strings.HasPrefix(got, "'=") {
		t.Fatalf("expected formula cell prefixed with quote, got %s", got)
	}
}
