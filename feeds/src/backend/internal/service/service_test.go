package service_test

import (
	"context"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dootask/feeds/internal/config"
	"github.com/dootask/feeds/internal/db"
	"github.com/dootask/feeds/internal/model"
	"github.com/dootask/feeds/internal/service"
	"github.com/dootask/feeds/internal/ssrf"
)

type mockFetcher struct {
	mu        sync.Mutex
	responses map[string]func(req ssrf.FetchRequest) (*ssrf.FetchResponse, error)
}

func (m *mockFetcher) Fetch(_ context.Context, req ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
	m.mu.Lock()
	fn := m.responses[req.URL]
	m.mu.Unlock()
	if fn == nil {
		return &ssrf.FetchResponse{StatusCode: 404, FinalURL: req.URL}, nil
	}
	return fn(req)
}

func setupTestService(t *testing.T) (*service.Service, *mockFetcher, *model.User, *model.User) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test_feeds.db")
	sqlDB, err := db.OpenPath(dbPath)
	if err != nil {
		t.Fatalf("OpenPath: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	cfg := &config.Config{
		DefaultPollMinutes: 30,
		RetentionDays:      90,
		MaxEntriesPerSrc:   2000,
	}
	mf := &mockFetcher{responses: map[string]func(req ssrf.FetchRequest) (*ssrf.FetchResponse, error){}}
	svc := service.New(sqlDB, cfg, mf)
	// Fixed midday time outside default quiet hours (22:00-08:00 Asia/Shanghai)
	svc.SetNowFunc(func() time.Time {
		return time.Date(2026, 12, 29, 6, 0, 0, 0, time.UTC) // 14:00 Asia/Shanghai
	})

	admin := &model.User{ID: 1, Nickname: "Alice Admin", IsAdmin: true, DepartmentIDs: []int{10}}
	member := &model.User{ID: 2, Nickname: "Bob Member", IsAdmin: false, DepartmentIDs: []int{10}}
	return svc, mf, admin, member
}

// Blocking Case 1: Two sources publishing the same story -> single group push, still switchable attributions!
func TestCrossSourceClusterSinglePushAndSwitchAttribution(t *testing.T) {
	svc, mf, admin, _ := setupTestService(t)
	ch, err := svc.CreateChannel(admin, service.ChannelInput{
		Name: "Cloud Radar", Visibility: "team", TargetGroupID: 500, TargetGroupName: "Ops Group",
	}, "req1")
	if err != nil {
		t.Fatalf("CreateChannel: %v", err)
	}
	_, err = svc.CreateRule(admin, service.RuleInput{
		ChannelID: ch.ID, Name: "K8s Urgent", Priority: "high", Action: "push_now",
		Keywords: []string{"Kubernetes"}, TargetGroupID: 500, TargetGroup: "Ops Group",
	}, "req2")
	if err != nil {
		t.Fatalf("CreateRule: %v", err)
	}

	urlA := "https://source-a.example.org/rss.xml"
	urlB := "https://source-b.example.org/rss.xml"
	srcA, err := svc.CreateSource(admin, service.SourceInput{ChannelID: ch.ID, Title: "Source A", FeedURL: urlA}, "req3")
	if err != nil {
		t.Fatalf("CreateSource A: %v", err)
	}
	srcB, err := svc.CreateSource(admin, service.SourceInput{ChannelID: ch.ID, Title: "Source B", FeedURL: urlB}, "req4")
	if err != nil {
		t.Fatalf("CreateSource B: %v", err)
	}

	mf.responses[urlA] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{
			StatusCode: 200, FinalURL: urlA, ETag: `"a-1"`,
			Body: []byte(`<rss version="2.0"><channel><title>Source A</title><item>
				<guid>a-k8s</guid><title>Kubernetes 1.33 Releases Native Sidecars</title>
				<link>https://source-a.example.org/k8s-1-33</link>
				<description>Source A coverage of Kubernetes 1.33</description>
				<pubDate>Tue, 29 Dec 2026 05:50:00 +0000</pubDate>
			</item></channel></rss>`),
		}, nil
	}
	mf.responses[urlB] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{
			StatusCode: 200, FinalURL: urlB, ETag: `"b-1"`,
			Body: []byte(`<rss version="2.0"><channel><title>Source B</title><item>
				<guid>b-k8s</guid><title>Kubernetes 1.33 Releases Native Sidecars</title>
				<link>https://source-b.example.org/k8s-1-33-report</link>
				<description>Source B perspective on Kubernetes 1.33</description>
				<pubDate>Tue, 29 Dec 2026 05:55:00 +0000</pubDate>
			</item></channel></rss>`),
		}, nil
	}

	outA, err := svc.FetchSource(context.Background(), admin, srcA.ID, false)
	if err != nil {
		t.Fatalf("FetchSource A: %v", err)
	}
	if outA.AddedCount != 1 || outA.PushedCount != 1 {
		t.Fatalf("expected first source to add 1 and push 1, got %+v", outA)
	}

	outB, err := svc.FetchSource(context.Background(), admin, srcB.ID, false)
	if err != nil {
		t.Fatalf("FetchSource B: %v", err)
	}
	if outB.AddedCount != 1 || outB.ClusteredCount != 1 || outB.PushedCount != 0 || outB.SuppressedPushes != 1 {
		t.Fatalf("expected second source to cluster and suppress duplicate push, got %+v", outB)
	}

	// Verify both attributions are switchable in the cluster
	entries, err := svc.ListEntries(admin, service.EntryQuery{ChannelID: ch.ID})
	if err != nil || len(entries.Items) != 2 {
		t.Fatalf("expected 2 entries in cluster, got %v / %d", err, len(entries.Items))
	}
	if entries.Items[0].ClusterID != entries.Items[1].ClusterID {
		t.Fatalf("expected identical ClusterID across both sources")
	}
	attrs, err := svc.GetClusterSources(admin, entries.Items[0].ClusterID)
	if err != nil || len(attrs) != 2 {
		t.Fatalf("expected 2 switchable source attributions, got %+v (%v)", attrs, err)
	}
}

// Blocking Case 2: 304 Not Modified does not increase unread count.
func TestHTTP304DoesNotIncreaseUnread(t *testing.T) {
	svc, mf, admin, _ := setupTestService(t)
	ch, _ := svc.CreateChannel(admin, service.ChannelInput{Name: "ETag Channel", Visibility: "team"}, "r1")
	u := "https://etag.example.org/rss.xml"
	src, _ := svc.CreateSource(admin, service.SourceInput{ChannelID: ch.ID, Title: "ETag Feed", FeedURL: u}, "r2")

	mf.responses[u] = func(req ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		if req.ETag == `"v1"` {
			return &ssrf.FetchResponse{StatusCode: http.StatusNotModified, FinalURL: u}, nil
		}
		return &ssrf.FetchResponse{
			StatusCode: 200, ETag: `"v1"`, FinalURL: u,
			Body: []byte(`<rss version="2.0"><channel><title>ETag Feed</title>
				<item><guid>e1</guid><title>Story One</title><link>https://etag.example.org/1</link><description>Body 1</description></item>
				<item><guid>e2</guid><title>Story Two</title><link>https://etag.example.org/2</link><description>Body 2</description></item>
			</channel></rss>`),
		}, nil
	}

	out1, _ := svc.FetchSource(context.Background(), admin, src.ID, false)
	if out1.AddedCount != 2 {
		t.Fatalf("expected 2 added, got %+v", out1)
	}
	dash1, _ := svc.GetDashboard(admin)
	if dash1.UnreadCount != 2 {
		t.Fatalf("expected unread=2, got %d", dash1.UnreadCount)
	}

	// Second fetch sends If-None-Match: "v1" -> receives 304
	out2, err := svc.FetchSource(context.Background(), admin, src.ID, false)
	if err != nil || !out2.NotModified || out2.AddedCount != 0 {
		t.Fatalf("expected 304 not modified with 0 added, got %+v (%v)", out2, err)
	}
	dash2, _ := svc.GetDashboard(admin)
	if dash2.UnreadCount != 2 {
		t.Fatalf("304 changed unread count: got %d, want 2", dash2.UnreadCount)
	}
}

// Blocking Case 3: One user marking read does NOT affect another user's unread; team triage does NOT alter personal read.
func TestPersonalReadIsolationAndTeamTriageDecoupling(t *testing.T) {
	svc, mf, alice, bob := setupTestService(t)
	ch, _ := svc.CreateChannel(alice, service.ChannelInput{Name: "Team Intel", Visibility: "team"}, "r1")
	u := "https://team.example.org/rss.xml"
	src, _ := svc.CreateSource(alice, service.SourceInput{ChannelID: ch.ID, Title: "Team Feed", FeedURL: u}, "r2")
	mf.responses[u] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{
			StatusCode: 200, FinalURL: u,
			Body: []byte(`<rss version="2.0"><channel><title>Team Feed</title>
				<item><guid>t1</guid><title>Market Signal Alpha</title><link>https://team.example.org/alpha</link><description>Details</description></item>
			</channel></rss>`),
		}, nil
	}
	_, _ = svc.FetchSource(context.Background(), alice, src.ID, false)

	listAlice, _ := svc.ListEntries(alice, service.EntryQuery{ChannelID: ch.ID})
	entryID := listAlice.Items[0].ID

	// Alice marks read and stars
	_, err := svc.SetRead(alice, entryID, true)
	if err != nil {
		t.Fatalf("SetRead alice: %v", err)
	}
	_, _ = svc.SetStarred(alice, entryID, true)

	// Alice claims team triage
	_, err = svc.UpdateTriage(alice, entryID, service.TriageInput{Status: "claimed", Priority: "high", Note: "Reviewing"}, "r3")
	if err != nil {
		t.Fatalf("UpdateTriage: %v", err)
	}

	// Verify Bob STILL sees unread=1, not starred, while seeing shared triage=claimed!
	dashAlice, _ := svc.GetDashboard(alice)
	dashBob, _ := svc.GetDashboard(bob)
	if dashAlice.UnreadCount != 0 || dashBob.UnreadCount != 1 {
		t.Fatalf("isolation broken: alice unread=%d, bob unread=%d", dashAlice.UnreadCount, dashBob.UnreadCount)
	}
	bobEntry, err := svc.GetEntry(bob, entryID)
	if err != nil {
		t.Fatalf("GetEntry bob: %v", err)
	}
	if bobEntry.IsRead || bobEntry.IsStarred {
		t.Fatalf("bob personal marks polluted: read=%v starred=%v", bobEntry.IsRead, bobEntry.IsStarred)
	}
	if bobEntry.Triage.Status != "claimed" || bobEntry.Triage.AssigneeID != alice.ID {
		t.Fatalf("bob did not see shared team triage: %+v", bobEntry.Triage)
	}
}

// Blocking Case 4: Public curated share strictly forbids private sources and exposes ONLY approved title + original URL.
func TestPublicCuratedShareBlocksPrivateSourcesAndFullText(t *testing.T) {
	svc, mf, alice, bob := setupTestService(t)
	teamCh, _ := svc.CreateChannel(alice, service.ChannelInput{Name: "Public Tech", Visibility: "team"}, "r1")
	privCh, _ := svc.CreateChannel(alice, service.ChannelInput{Name: "Alice Private", Visibility: "personal"}, "r2")

	// Creating public share on personal channel must fail
	if _, err := svc.CreateShareGrant(alice, service.ShareGrantInput{ChannelID: privCh.ID, Name: "Leak"}, "r3"); err == nil {
		t.Fatalf("expected CreateShareGrant on personal channel to be rejected")
	}

	pubURL := "https://pub.example.org/rss.xml"
	privURL := "https://priv.example.org/rss.xml"
	pubSrc, _ := svc.CreateSource(alice, service.SourceInput{ChannelID: teamCh.ID, Scope: "public_team", Title: "Public Source", FeedURL: pubURL}, "r4")
	privSrc, _ := svc.CreateSource(alice, service.SourceInput{ChannelID: teamCh.ID, Scope: "private_personal", Title: "Private Source", FeedURL: privURL}, "r5")

	mf.responses[pubURL] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{
			StatusCode: 200, FinalURL: pubURL,
			Body: []byte(`<rss version="2.0"><channel><title>Public</title>
				<item><guid>p1</guid><title>Approved Story</title><link>https://pub.example.org/p1</link><description>Internal full summary text</description></item>
				<item><guid>p2</guid><title>Unapproved Story</title><link>https://pub.example.org/p2</link><description>Unapproved</description></item>
			</channel></rss>`),
		}, nil
	}
	mf.responses[privURL] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{
			StatusCode: 200, FinalURL: privURL,
			Body: []byte(`<rss version="2.0"><channel><title>Private</title>
				<item><guid>priv1</guid><title>Top Secret Private Item</title><link>https://priv.example.org/s1</link><description>Secret</description></item>
			</channel></rss>`),
		}, nil
	}
	_, _ = svc.FetchSource(context.Background(), alice, pubSrc.ID, false)
	_, _ = svc.FetchSource(context.Background(), alice, privSrc.ID, false)

	// Bob cannot even see Alice's private source entries
	bobEntries, _ := svc.ListEntries(bob, service.EntryQuery{ChannelID: teamCh.ID})
	for _, e := range bobEntries.Items {
		if e.SourceID == privSrc.ID {
			t.Fatalf("bob leaked private source entry: %+v", e)
		}
	}

	// Attempting to approve private source entry for public share MUST fail
	privEntries, _ := svc.ListEntries(alice, service.EntryQuery{SourceID: privSrc.ID})
	if _, err := svc.SetPublicApproval(alice, privEntries.Items[0].ID, true, "Should Fail", "r6"); err == nil {
		t.Fatalf("expected SetPublicApproval on private source to fail")
	}

	// Approve only p1 from public source with curated title
	pubEntries, _ := svc.ListEntries(alice, service.EntryQuery{SourceID: pubSrc.ID})
	var p1ID string
	for _, e := range pubEntries.Items {
		if e.GUID == "p1" {
			p1ID = e.ID
		}
	}
	if _, err := svc.SetPublicApproval(alice, p1ID, true, "Curated Public Title", "r7"); err != nil {
		t.Fatalf("SetPublicApproval p1: %v", err)
	}

	grant, err := svc.CreateShareGrant(alice, service.ShareGrantInput{ChannelID: teamCh.ID, Name: "Weekly Links"}, "r8")
	if err != nil {
		t.Fatalf("CreateShareGrant: %v", err)
	}

	payload, err := svc.GetPublicShare(grant.RawToken, "")
	if err != nil {
		t.Fatalf("GetPublicShare: %v", err)
	}
	if len(payload.Items) != 1 {
		t.Fatalf("expected exactly 1 approved public item, got %d: %+v", len(payload.Items), payload.Items)
	}
	if payload.Items[0].Title != "Curated Public Title" || payload.Items[0].URL != "https://pub.example.org/p1" {
		t.Fatalf("unexpected public curated item: %+v", payload.Items[0])
	}

	// Clone channel must NOT copy private_personal source
	cloned, err := svc.CloneChannel(alice, teamCh.ID, "Cloned Team", "r9")
	if err != nil {
		t.Fatalf("CloneChannel: %v", err)
	}
	clonedSources, _ := svc.ListSources(alice, cloned.ID, "")
	if len(clonedSources) != 1 || clonedSources[0].Scope != "public_team" {
		t.Fatalf("expected cloned channel to contain only public_team source, got %+v", clonedSources)
	}

	// Revoking share grant immediately invalidates public access
	_ = svc.RevokeShareGrant(alice, grant.ID, "r10")
	if _, err := svc.GetPublicShare(grant.RawToken, ""); err == nil {
		t.Fatalf("expected revoked share grant to return error")
	}
}

// Blocking Case 5: Consecutive failures -> backoff -> paused -> recovery does NOT flood historical group pushes!
func TestBackoffRecoveryDoesNotFloodHistoricalPushes(t *testing.T) {
	svc, mf, admin, _ := setupTestService(t)
	ch, _ := svc.CreateChannel(admin, service.ChannelInput{
		Name: "Alert Channel", Visibility: "team", TargetGroupID: 777, TargetGroupName: "Alerts",
	}, "r1")
	_, _ = svc.CreateRule(admin, service.RuleInput{
		ChannelID: ch.ID, Name: "All Alert", Priority: "high", Action: "push_now",
		Keywords: []string{"Alert"}, TargetGroupID: 777, TargetGroup: "Alerts",
	}, "r2")

	u := "https://flaky.example.org/rss.xml"
	src, _ := svc.CreateSource(admin, service.SourceInput{ChannelID: ch.ID, Title: "Flaky Feed", FeedURL: u}, "r3")

	// Simulate 5 consecutive 503 failures
	mf.responses[u] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{StatusCode: 503, RetryAfter: 5 * time.Minute, FinalURL: u}, nil
	}
	for i := 1; i <= 5; i++ {
		out, err := svc.FetchSource(context.Background(), admin, src.ID, false)
		if err != nil {
			t.Fatalf("failure %d unexpected err: %v", i, err)
		}
		if i < 5 && out.Status != "backoff" {
			t.Fatalf("attempt %d: expected backoff, got %s", i, out.Status)
		}
		if i == 5 && out.Status != "paused" {
			t.Fatalf("attempt 5: expected paused, got %s", out.Status)
		}
	}

	// Now source recovers with a backlog of 6 matching items -> MUST NOT push historical flood!
	mf.responses[u] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{
			StatusCode: 200, FinalURL: u,
			Body: []byte(`<rss version="2.0"><channel><title>Flaky Feed</title>
				<item><guid>h1</guid><title>Alert Backlog 1</title><link>https://flaky.example.org/1</link><pubDate>Mon, 28 Dec 2026 01:00:00 +0000</pubDate></item>
				<item><guid>h2</guid><title>Alert Backlog 2</title><link>https://flaky.example.org/2</link><pubDate>Mon, 28 Dec 2026 02:00:00 +0000</pubDate></item>
				<item><guid>h3</guid><title>Alert Backlog 3</title><link>https://flaky.example.org/3</link><pubDate>Mon, 28 Dec 2026 03:00:00 +0000</pubDate></item>
				<item><guid>h4</guid><title>Alert Backlog 4</title><link>https://flaky.example.org/4</link><pubDate>Mon, 28 Dec 2026 04:00:00 +0000</pubDate></item>
			</channel></rss>`),
		}, nil
	}

	recOut, err := svc.FetchSource(context.Background(), admin, src.ID, true)
	if err != nil {
		t.Fatalf("recovery fetch error: %v", err)
	}
	if recOut.Status != "active" || recOut.AddedCount != 4 || recOut.PushedCount != 0 || recOut.HistoricalMuted != 4 {
		t.Fatalf("expected recovery to silence historical flood: got %+v", recOut)
	}
}

func TestRevisionDiffOPMLCSVAndRetention(t *testing.T) {
	svc, mf, admin, _ := setupTestService(t)
	ch, _ := svc.CreateChannel(admin, service.ChannelInput{Name: "Ops", Visibility: "team"}, "r1")
	u := "https://rev.example.org/rss.xml"
	src, _ := svc.CreateSource(admin, service.SourceInput{ChannelID: ch.ID, Title: "Rev Feed", FeedURL: u}, "r2")

	// Initial fetch
	mf.responses[u] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{
			StatusCode: 200, FinalURL: u,
			Body: []byte(`<rss version="2.0"><channel><title>Rev</title>
				<item><guid>g1</guid><title>=CMD|Formula Title</title><link>https://rev.example.org/1</link><description>Original summary</description><pubDate>Tue, 01 Jan 2025 00:00:00 +0000</pubDate></item>
			</channel></rss>`),
		}, nil
	}
	_, _ = svc.FetchSource(context.Background(), admin, src.ID, false)

	// Revision fetch with same GUID and updated summary
	mf.responses[u] = func(_ ssrf.FetchRequest) (*ssrf.FetchResponse, error) {
		return &ssrf.FetchResponse{
			StatusCode: 200, FinalURL: u,
			Body: []byte(`<rss version="2.0"><channel><title>Rev</title>
				<item><guid>g1</guid><title>=CMD|Formula Title Revised</title><link>https://rev.example.org/1</link><description>Updated summary with details</description><pubDate>Tue, 01 Jan 2025 00:00:00 +0000</pubDate></item>
			</channel></rss>`),
		}, nil
	}
	outRev, _ := svc.FetchSource(context.Background(), admin, src.ID, false)
	if outRev.UpdatedCount != 1 {
		t.Fatalf("expected 1 revised entry, got %+v", outRev)
	}
	entries, _ := svc.ListEntries(admin, service.EntryQuery{ChannelID: ch.ID})
	if entries.Items[0].RevisionCount != 1 || entries.Items[0].RevisionDiff == nil {
		t.Fatalf("expected revision diff to be recorded: %+v", entries.Items[0])
	}

	// CSV formula injection defense
	csvBytes, err := svc.ExportEntriesCSV(admin, service.EntryQuery{ChannelID: ch.ID})
	if err != nil {
		t.Fatalf("ExportEntriesCSV: %v", err)
	}
	if !strings.Contains(string(csvBytes), "'=CMD|Formula Title Revised") {
		t.Fatalf("CSV did not neutralize leading '=' formula: %s", string(csvBytes))
	}

	// Starred entry MUST survive retention cleanup even though published in 2025!
	_, _ = svc.SetStarred(admin, entries.Items[0].ID, true)
	cleanRes, err := svc.RunRetentionCleanup(admin)
	if err != nil {
		t.Fatalf("RunRetentionCleanup: %v", err)
	}
	if cleanRes.PrunedEntries != 0 || cleanRes.PreservedStarred != 1 {
		t.Fatalf("starred item should be preserved: %+v", cleanRes)
	}

	// OPML import rejects SSRF internal URL and imports valid public URL
	opml := `<?xml version="1.0"?><opml version="2.0"><body>
		<outline text="Tech">
			<outline text="Bad Local" xmlUrl="http://127.0.0.1/secret.xml"/>
			<outline text="Good Public" xmlUrl="https://valid.example.org/feed.xml"/>
		</outline>
	</body></opml>`
	impRes, err := svc.ImportOPML(admin, ch.ID, "public_team", []byte(opml), "r5")
	if err != nil {
		t.Fatalf("ImportOPML: %v", err)
	}
	if impRes.Added != 1 || impRes.Errors != 1 {
		t.Fatalf("expected 1 added and 1 SSRF error in OPML import, got %+v", impRes)
	}
}
