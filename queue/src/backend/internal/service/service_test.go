package service_test

import (
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dootask/queue/internal/config"
	"github.com/dootask/queue/internal/db"
	"github.com/dootask/queue/internal/model"
	"github.com/dootask/queue/internal/service"
	"github.com/dootask/queue/internal/sse"
)

func setupTestEnv(t *testing.T) (*service.Service, *model.User, *model.Site, *model.Queue, *model.Window, *model.Window) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test.db")
	sqlDB, err := db.OpenPath(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	cfg := &config.Config{
		AppSecret:            "test-secret-0123456789",
		DefaultPriorityRatio: 3,
	}
	svc := service.New(sqlDB, cfg, sse.NewHub())
	admin := &model.User{ID: 100, Nickname: "Admin", IsAdmin: true, IsSystemAdmin: true}

	allowRemote := true
	site, err := svc.CreateSite(admin, service.SiteInput{
		Code:                "TEST-HQ",
		Name:                "Test Hall",
		Timezone:            "Asia/Shanghai",
		AllowRemoteTake:     &allowRemote,
		PriorityRatioNormal: 3,
		PriorityRatioVIP:    1,
		LongWaitBoostMin:    30,
		MissedGraceMin:      15,
	})
	if err != nil {
		t.Fatalf("create site: %v", err)
	}
	prio := true
	qA, err := svc.CreateQueue(admin, site.ID, service.QueueInput{
		Code:                "Q-A",
		Name:                "General",
		Prefix:              "A",
		PriorityEnabled:     &prio,
		PriorityRatioNormal: 3,
		PriorityRatioVIP:    1,
	})
	if err != nil {
		t.Fatalf("create queue: %v", err)
	}
	w1, err := svc.CreateWindow(admin, site.ID, service.WindowInput{
		Code: "W01", Name: "Counter 1", Zone: "East", SkillQueueIDs: []string{qA.ID}, Status: "open",
	})
	if err != nil {
		t.Fatalf("create w1: %v", err)
	}
	w2, err := svc.CreateWindow(admin, site.ID, service.WindowInput{
		Code: "W02", Name: "Counter 2", Zone: "East", SkillQueueIDs: []string{qA.ID}, Status: "open",
	})
	if err != nil {
		t.Fatalf("create w2: %v", err)
	}
	return svc, admin, site, qA, w1, w2
}

// Blocking Case 1: Two windows concurrently race to claim the last waiting ticket -> strictly ONE succeeds.
func TestConcurrentCallNextLastTicket(t *testing.T) {
	svc, admin, site, qA, w1, w2 := setupTestEnv(t)

	res, err := svc.IssueTicket(admin, service.IssueTicketInput{
		SiteID: site.ID, QueueID: qA.ID, Source: "desk",
	})
	if err != nil {
		t.Fatalf("issue ticket: %v", err)
	}

	var wg sync.WaitGroup
	results := make([]*model.Ticket, 2)
	errs := make([]error, 2)
	start := make(chan struct{})

	for idx, wid := range []string{w1.ID, w2.ID} {
		wg.Add(1)
		go func(i int, windowID string) {
			defer wg.Done()
			<-start
			tk, _, err := svc.CallNext(admin, windowID, "")
			results[i] = tk
			errs[i] = err
		}(idx, wid)
	}
	close(start)
	wg.Wait()

	successCount := 0
	noTicketCount := 0
	for i := range 2 {
		if errs[i] == nil && results[i] != nil {
			successCount++
			if results[i].ID != res.Ticket.ID {
				t.Fatalf("unexpected ticket id %s", results[i].ID)
			}
		} else if errors.Is(errs[i], service.ErrNoWaitingTicket) {
			noTicketCount++
		} else {
			t.Fatalf("unexpected error for window %d: %v", i, errs[i])
		}
	}
	if successCount != 1 || noTicketCount != 1 {
		t.Fatalf("expected exactly 1 success and 1 ErrNoWaitingTicket, got success=%d noTicket=%d", successCount, noTicketCount)
	}
}

// Blocking Case 2: Cross-midnight rollover creates new service day without colliding or clearing yesterday's active service.
func TestCrossMidnightNoCollision(t *testing.T) {
	svc, admin, site, qA, w1, _ := setupTestEnv(t)
	loc, _ := time.LoadLocation("Asia/Shanghai")

	// Day 1: 2026-12-29 23:55 local
	day1 := time.Date(2026, 12, 29, 23, 55, 0, 0, loc)
	svc.SetNowFunc(func() time.Time { return day1.UTC() })

	t1Res, err := svc.IssueTicket(admin, service.IssueTicketInput{
		SiteID: site.ID, QueueID: qA.ID, Source: "desk",
	})
	if err != nil {
		t.Fatalf("issue day1 ticket: %v", err)
	}
	if t1Res.Ticket.TicketNo != "A001" || t1Res.Ticket.ServiceDate != "2026-12-29" {
		t.Fatalf("expected A001 on 2026-12-29, got %s on %s", t1Res.Ticket.TicketNo, t1Res.Ticket.ServiceDate)
	}
	// Call and start serving day1 ticket so it stays active across midnight
	called, _, err := svc.CallNext(admin, w1.ID, qA.ID)
	if err != nil {
		t.Fatalf("call day1 ticket: %v", err)
	}
	if _, err := svc.StartServing(admin, w1.ID, called.ID); err != nil {
		t.Fatalf("start serving day1: %v", err)
	}

	// Day 2: 2026-12-30 00:05 local (cross midnight!)
	day2 := time.Date(2026, 12, 30, 0, 5, 0, 0, loc)
	svc.SetNowFunc(func() time.Time { return day2.UTC() })

	t2Res, err := svc.IssueTicket(admin, service.IssueTicketInput{
		SiteID: site.ID, QueueID: qA.ID, Source: "desk",
	})
	if err != nil {
		t.Fatalf("issue day2 ticket: %v", err)
	}
	if t2Res.Ticket.TicketNo != "A001" || t2Res.Ticket.ServiceDate != "2026-12-30" {
		t.Fatalf("expected new A001 on 2026-12-30, got %s on %s", t2Res.Ticket.TicketNo, t2Res.Ticket.ServiceDate)
	}
	if t2Res.Ticket.ID == t1Res.Ticket.ID || t2Res.Ticket.ServiceDayID == t1Res.Ticket.ServiceDayID {
		t.Fatalf("day1 and day2 tickets must have distinct IDs and service_day_ids")
	}

	// Yesterday's active ticket must NOT be cleared or overwritten!
	reloadedDay1, err := svc.GetTicketByID(t1Res.Ticket.ID)
	if err != nil {
		t.Fatalf("reload day1 ticket: %v", err)
	}
	if reloadedDay1.Status != model.TicketStatusServing {
		t.Fatalf("expected day1 ticket to remain serving across midnight, got %s", reloadedDay1.Status)
	}
}

// Blocking Case 4: Pausing all bound windows stops wait-time estimation; <3 samples marks unknown; >=3 samples estimates range.
func TestAllWindowsPausedStopsEstimateAndInsufficientSamples(t *testing.T) {
	svc, admin, site, qA, w1, w2 := setupTestEnv(t)
	base := time.Date(2026, 12, 29, 10, 0, 0, 0, time.UTC)

	// 1. With 0 completed samples and 2 open windows -> unknown
	est, err := svc.EstimateWait(qA.ID, nil)
	if err != nil {
		t.Fatalf("estimate 0 samples: %v", err)
	}
	if est.EstimateStatus != "unknown" || est.EstimatedMinMinutes != nil {
		t.Fatalf("expected unknown estimate with <3 samples, got %+v", est)
	}

	// 2. Complete 3 tickets (each taking 5 minutes of service)
	for i := range 3 {
		svc.SetNowFunc(func() time.Time { return base.Add(time.Duration(i*10) * time.Minute) })
		_, err := svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "desk"})
		if err != nil {
			t.Fatalf("issue sample %d: %v", i, err)
		}
		tk, _, err := svc.CallNext(admin, w1.ID, qA.ID)
		if err != nil {
			t.Fatalf("call sample %d: %v", i, err)
		}
		svc.SetNowFunc(func() time.Time { return base.Add(time.Duration(i*10+1) * time.Minute) })
		if _, err := svc.StartServing(admin, w1.ID, tk.ID); err != nil {
			t.Fatalf("serve sample %d: %v", i, err)
		}
		svc.SetNowFunc(func() time.Time { return base.Add(time.Duration(i*10+6) * time.Minute) })
		if _, err := svc.CompleteTicket(admin, w1.ID, tk.ID); err != nil {
			t.Fatalf("complete sample %d: %v", i, err)
		}
	}

	// Add 2 waiting tickets -> should compute valid ok estimate
	_, _ = svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "desk"})
	_, _ = svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "desk"})

	estOk, err := svc.EstimateWait(qA.ID, nil)
	if err != nil {
		t.Fatalf("estimate ok: %v", err)
	}
	if estOk.EstimateStatus != "ok" || estOk.EstimatedMinMinutes == nil || estOk.EstimatedMaxMinutes == nil {
		t.Fatalf("expected ok estimate with 3 samples & 2 open windows, got %+v", estOk)
	}

	// 3. Pause ALL windows -> estimate must immediately stop ("paused", nil minutes)
	if _, err := svc.SetWindowStatus(admin, w1.ID, "paused", "break"); err != nil {
		t.Fatalf("pause w1: %v", err)
	}
	if _, err := svc.SetWindowStatus(admin, w2.ID, "paused", "break"); err != nil {
		t.Fatalf("pause w2: %v", err)
	}

	estPaused, err := svc.EstimateWait(qA.ID, nil)
	if err != nil {
		t.Fatalf("estimate paused: %v", err)
	}
	if estPaused.EstimateStatus != "paused" || estPaused.EstimatedMinMinutes != nil || estPaused.EstimatedMaxMinutes != nil {
		t.Fatalf("expected paused estimate when all windows paused, got %+v", estPaused)
	}
}

// Blocking Case 5: Customer cancels waiting ticket -> cannot be recalled or requeued by any window.
func TestCustomerCancelledTicketCannotBeRecalled(t *testing.T) {
	svc, admin, site, qA, w1, _ := setupTestEnv(t)

	res, err := svc.IssueTicket(admin, service.IssueTicketInput{
		SiteID: site.ID, QueueID: qA.ID, Source: "qr", DeviceKey: "phone-1",
	})
	if err != nil {
		t.Fatalf("issue ticket: %v", err)
	}
	// Customer cancels
	cancelled, err := svc.CancelTicket(nil, res.Ticket.ID, "Customer left", "guest")
	if err != nil {
		t.Fatalf("cancel ticket: %v", err)
	}
	if cancelled.Status != model.TicketStatusCancelled {
		t.Fatalf("expected cancelled status, got %s", cancelled.Status)
	}

	// RecallMissed must fail with ErrInvalidState
	if _, _, err := svc.RecallMissed(admin, w1.ID, res.Ticket.ID); !errors.Is(err, service.ErrInvalidState) {
		t.Fatalf("expected ErrInvalidState on RecallMissed of cancelled ticket, got %v", err)
	}
	// RecallTicket must fail with ErrInvalidState
	if _, _, err := svc.RecallTicket(admin, w1.ID, res.Ticket.ID); !errors.Is(err, service.ErrInvalidState) {
		t.Fatalf("expected ErrInvalidState on RecallTicket of cancelled ticket, got %v", err)
	}
	// RequeueMissed must fail with ErrInvalidState
	if _, err := svc.RequeueMissed(admin, res.Ticket.ID, "try"); !errors.Is(err, service.ErrInvalidState) {
		t.Fatalf("expected ErrInvalidState on RequeueMissed of cancelled ticket, got %v", err)
	}
	// CallNext must NOT pick the cancelled ticket
	if _, _, err := svc.CallNext(admin, w1.ID, qA.ID); !errors.Is(err, service.ErrNoWaitingTicket) {
		t.Fatalf("expected ErrNoWaitingTicket after customer cancelled, got %v", err)
	}
}

// Fair 3:1 Priority Interleaving + Anti-Starvation + Duplicate DeviceKey Idempotency + Cross-Queue Transfer
func TestPriorityInterleavingAndIdempotencyAndTransfer(t *testing.T) {
	svc, admin, site, qA, w1, _ := setupTestEnv(t)
	base := time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC)

	// Duplicate device_key returns existing active ticket
	svc.SetNowFunc(func() time.Time { return base })
	r1, err := svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "kiosk", DeviceKey: "dev-dup"})
	if err != nil || r1.Deduplicated {
		t.Fatalf("first issue failed: %v", err)
	}
	r1Dup, err := svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "kiosk", DeviceKey: "dev-dup"})
	if err != nil || !r1Dup.Deduplicated || r1Dup.Ticket.ID != r1.Ticket.ID {
		t.Fatalf("expected deduplicated existing ticket, got dedup=%v err=%v", r1Dup.Deduplicated, err)
	}

	// Issue 3 more normal tickets + 1 priority ticket
	for i := 1; i <= 3; i++ {
		ts := base.Add(time.Duration(i) * time.Second)
		svc.SetNowFunc(func() time.Time { return ts })
		_, _ = svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "desk", Priority: "normal"})
	}
	svc.SetNowFunc(func() time.Time { return base.Add(5 * time.Second) })
	pRes, err := svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "desk", Priority: "priority", Reason: "VIP"})
	if err != nil {
		t.Fatalf("issue priority: %v", err)
	}

	// Call 4 tickets sequentially: with 3:1 ratio, first 3 calls MUST be normal, 4th MUST be the priority ticket!
	order := make([]string, 0, 4)
	for i := range 4 {
		tk, _, err := svc.CallNext(admin, w1.ID, qA.ID)
		if err != nil {
			t.Fatalf("call %d: %v", i, err)
		}
		order = append(order, tk.Priority)
		_, _ = svc.StartServing(admin, w1.ID, tk.ID)
		_, _ = svc.CompleteTicket(admin, w1.ID, tk.ID)
	}
	expected := []string{"normal", "normal", "normal", "priority"}
	for i := range expected {
		if order[i] != expected[i] {
			t.Fatalf("3:1 fairness violated: expected %v, got %v (prio ticket=%s)", expected, order, pRes.Ticket.TicketNo)
		}
	}

	// Cross-queue transfer preserves parent_ticket_id and marks original transferred
	qB, err := svc.CreateQueue(admin, site.ID, service.QueueInput{Code: "Q-B", Name: "Corporate", Prefix: "B"})
	if err != nil {
		t.Fatalf("create qB: %v", err)
	}
	tk, _, err := svc.CallNext(admin, w1.ID, qA.ID)
	if err != nil {
		t.Fatalf("call remaining normal: %v", err)
	}
	transferred, err := svc.TransferTicket(admin, tk.ID, service.TransferInput{TargetQueueID: qB.ID, Reason: "Need corp desk"})
	if err != nil {
		t.Fatalf("transfer: %v", err)
	}
	if transferred.QueueID != qB.ID || transferred.ParentTicketID != tk.ID || !strings.HasPrefix(transferred.TicketNo, "B") {
		t.Fatalf("unexpected transferred ticket: %+v", transferred)
	}
	origReloaded, _ := svc.GetTicketByID(tk.ID)
	if origReloaded.Status != model.TicketStatusTransferred {
		t.Fatalf("expected original ticket status transferred, got %s", origReloaded.Status)
	}

	// Formula injection protection on CSV cell
	if got := service.SanitizeCSVCell("=SUM(A1:A2)"); !strings.HasPrefix(got, "'=") {
		t.Fatalf("expected formula sanitization, got %q", got)
	}

	// Regression guard: ListSites / ListQueues / ListWindows must not deadlock on single-conn SQLite pool
	sites, err := svc.ListSites(admin)
	if err != nil || len(sites) == 0 {
		t.Fatalf("ListSites failed: %v", err)
	}
	if qs, err := svc.ListQueues(site.ID); err != nil || len(qs) < 2 {
		t.Fatalf("ListQueues failed: %v", err)
	}
	if ws, err := svc.ListWindows(site.ID); err != nil || len(ws) < 2 {
		t.Fatalf("ListWindows failed: %v", err)
	}
}
