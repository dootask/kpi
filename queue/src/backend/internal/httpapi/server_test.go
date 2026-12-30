package httpapi_test

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dootask/queue/internal/auth"
	"github.com/dootask/queue/internal/config"
	"github.com/dootask/queue/internal/db"
	"github.com/dootask/queue/internal/httpapi"
	"github.com/dootask/queue/internal/model"
	"github.com/dootask/queue/internal/service"
	"github.com/dootask/queue/internal/sse"
)

// Blocking Case 3: SSE disconnect & reconnect with Last-Event-ID strictly delivers ONLY unseen events (seq > Last-Event-ID)
// and NEVER replays old call announcements. Also tests strict Bearer auth and public grant revocation.
func TestSSEReconnectNoReplayAndSecurity(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "http.db")
	sqlDB, err := db.OpenPath(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	cfg := &config.Config{
		AppSecret:            "http-test-secret",
		StaticDir:            t.TempDir(),
		DefaultPriorityRatio: 3,
	}
	hub := sse.NewHub()
	svc := service.New(sqlDB, cfg, hub)

	admin := &model.User{ID: 1, Nickname: "Admin", IsAdmin: true, IsSystemAdmin: true}
	verifier := func(_ context.Context, token string) (*model.User, error) {
		if token == "valid-admin-token" {
			return admin, nil
		}
		return nil, fmt.Errorf("invalid token")
	}
	authenticator := auth.NewAuthenticator(cfg, verifier)
	srv := httpapi.NewServer(cfg, authenticator, svc)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	// 1. Auth boundary: x-user-id without Bearer MUST fail with 401
	req, _ := http.NewRequest("GET", ts.URL+"/api/me", nil)
	req.Header.Set("x-user-id", "1")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("req /api/me: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 when trusting only x-user-id, got %d", resp.StatusCode)
	}

	// Setup site, queue, window, and display screen grant
	site, err := svc.CreateSite(admin, service.SiteInput{Code: "S1", Name: "Main Hall", Timezone: "Asia/Shanghai"})
	if err != nil {
		t.Fatalf("create site: %v", err)
	}
	qA, err := svc.CreateQueue(admin, site.ID, service.QueueInput{Code: "QA", Name: "General", Prefix: "A"})
	if err != nil {
		t.Fatalf("create queue: %v", err)
	}
	w1, err := svc.CreateWindow(admin, site.ID, service.WindowInput{Code: "W01", Name: "Counter 1", Zone: "East", SkillQueueIDs: []string{qA.ID}})
	if err != nil {
		t.Fatalf("create window: %v", err)
	}
	grant, err := svc.CreateScreenGrant(admin, site.ID, service.CreateGrantInput{GrantType: "screen", Name: "East TV", Zone: "East"})
	if err != nil {
		t.Fatalf("create screen grant: %v", err)
	}

	// Issue 2 tickets and call both sequentially -> produces call_events with increasing seq
	_, _ = svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "desk"})
	_, _ = svc.IssueTicket(admin, service.IssueTicketInput{SiteID: site.ID, QueueID: qA.ID, Source: "desk"})

	tk1, ev1, err := svc.CallNext(admin, w1.ID, qA.ID)
	if err != nil {
		t.Fatalf("call 1: %v", err)
	}
	_, _ = svc.StartServing(admin, w1.ID, tk1.ID)
	_, _ = svc.CompleteTicket(admin, w1.ID, tk1.ID)

	tk2, ev2, err := svc.CallNext(admin, w1.ID, qA.ID)
	if err != nil {
		t.Fatalf("call 2: %v", err)
	}
	if ev2.Seq <= ev1.Seq {
		t.Fatalf("expected strictly increasing seq: ev1=%d ev2=%d", ev1.Seq, ev2.Seq)
	}

	// Reconnect SSE stream with Last-Event-ID = ev1.Seq -> must catch up ONLY events with seq > ev1.Seq (never ev1!)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	sseReq, _ := http.NewRequestWithContext(ctx, "GET", ts.URL+"/api/public/screen/"+grant.RawToken+"/stream", nil)
	sseReq.Header.Set("Last-Event-ID", fmt.Sprintf("%d", ev1.Seq))
	sseResp, err := http.DefaultClient.Do(sseReq)
	if err != nil {
		t.Fatalf("sse connect: %v", err)
	}
	defer sseResp.Body.Close()
	if sseResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on SSE stream, got %d", sseResp.StatusCode)
	}

	scanner := bufio.NewScanner(sseResp.Body)
	var seenSeqs []int64
	var seenTickets []string
	for scanner.Scan() {
		line := scanner.Text()
		if strings.HasPrefix(line, "data: ") {
			var payload struct {
				Seq       int64  `json:"seq"`
				TicketNo  string `json:"ticket_no"`
				EventType string `json:"event_type"`
			}
			if err := json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &payload); err == nil {
				seenSeqs = append(seenSeqs, payload.Seq)
				if payload.EventType == "called" {
					seenTickets = append(seenTickets, payload.TicketNo)
				}
				if payload.Seq == ev2.Seq {
					cancel()
					break
				}
			}
		}
	}

	for _, seq := range seenSeqs {
		if seq <= ev1.Seq {
			t.Fatalf("SSE replayed old event seq=%d (Last-Event-ID was %d)", seq, ev1.Seq)
		}
	}
	if len(seenTickets) != 1 || seenTickets[0] != tk2.TicketNo {
		t.Fatalf("expected only new called ticket %s after Last-Event-ID=%d, got %v", tk2.TicketNo, ev1.Seq, seenTickets)
	}

	// Revoke grant -> public screen endpoint must immediately reject with 404
	if err := svc.RevokeScreenGrant(admin, grant.ID); err != nil {
		t.Fatalf("revoke grant: %v", err)
	}
	revResp, err := http.Get(ts.URL + "/api/public/screen/" + grant.RawToken)
	if err != nil {
		t.Fatalf("get revoked screen: %v", err)
	}
	_ = revResp.Body.Close()
	if revResp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for revoked screen grant, got %d", revResp.StatusCode)
	}
}
