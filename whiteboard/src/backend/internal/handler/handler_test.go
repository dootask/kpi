package handler

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/dootask/whiteboard/internal/auth"
	"github.com/dootask/whiteboard/internal/config"
	"github.com/dootask/whiteboard/internal/db"
	"github.com/dootask/whiteboard/internal/hub"
	"github.com/dootask/whiteboard/internal/model"
	"github.com/dootask/whiteboard/internal/static"
	_ "modernc.org/sqlite"
)

func setupTestServer(t *testing.T) (*httptest.Server, *db.Store) {
	t.Helper()
	dir := t.TempDir()
	cfg := &config.Config{
		DBPath:    filepath.Join(dir, "test.db"),
		StaticDir: dir,
		Version:   "0.1.0",
		SkipSeed:  false,
		AppSecret: "test-secret-key",
	}
	store, err := db.Open(db.OpenOptions{
		Path:         cfg.DBPath,
		SkipSeed:     cfg.SkipSeed,
		TicketSecret: cfg.AppSecret,
	})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })

	authenticator := auth.NewAuthenticator(cfg, func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "dta_alice":
			return &model.User{ID: 1, Nickname: "Alice", IsSystemAdmin: true}, nil
		case "dta_bob":
			return &model.User{ID: 2, Nickname: "Bob", IsSystemAdmin: false}, nil
		case "dta_carol":
			return &model.User{ID: 3, Nickname: "Carol", IsSystemAdmin: false}, nil
		default:
			return nil, nil
		}
	})
	h := hub.New(authenticator)
	srv := NewServer(cfg, store, authenticator, h, static.NewHandler(dir))
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)
	return ts, store
}

func doJSONHeaders(t *testing.T, method, url, token string, headers map[string]string, body any) *http.Response {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatal(err)
		}
	}
	req, err := http.NewRequest(method, url, &buf)
	if err != nil {
		t.Fatal(err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

func doJSON(t *testing.T, method, url, token string, body any) *http.Response {
	return doJSONHeaders(t, method, url, token, nil, body)
}

func TestSmoothMigrationFromLegacySchema(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "legacy.db")

	// Simulate an existing v0.1.0 database before new columns existed
	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	_, err = rawDB.Exec(`
		CREATE TABLE boards (
			id TEXT PRIMARY KEY,
			space_id TEXT NOT NULL DEFAULT '',
			title TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			elements_json TEXT NOT NULL DEFAULT '[]',
			app_state_json TEXT NOT NULL DEFAULT '{}',
			files_json TEXT NOT NULL DEFAULT '{}',
			element_count INTEGER NOT NULL DEFAULT 0,
			version INTEGER NOT NULL DEFAULT 1,
			starred INTEGER NOT NULL DEFAULT 0,
			share_enabled INTEGER NOT NULL DEFAULT 0,
			share_token TEXT NOT NULL UNIQUE,
			created_by INTEGER NOT NULL DEFAULT 0,
			created_by_name TEXT NOT NULL DEFAULT '',
			updated_by INTEGER NOT NULL DEFAULT 0,
			updated_by_name TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);
		INSERT INTO boards (id, title, share_token, created_at, updated_at)
		VALUES ('wb_legacy_1', 'Existing Board', 'legacy_tok_123', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
	`)
	if err != nil {
		t.Fatal(err)
	}
	_ = rawDB.Close()

	// Opening with Store must migrate smoothly and preserve existing row
	store, err := db.Open(db.OpenOptions{Path: dbPath, SkipSeed: true, TicketSecret: "sec"})
	if err != nil {
		t.Fatalf("migration open failed: %v", err)
	}
	defer func() { _ = store.Close() }()

	board, err := store.GetBoard("wb_legacy_1", &model.User{ID: 1})
	if err != nil {
		t.Fatalf("legacy board missing after migration: %v", err)
	}
	if board.Title != "Existing Board" || board.AccessMode != "all_edit" || board.ShareMode != "view" {
		t.Fatalf("unexpected migrated board defaults: %+v", board)
	}
}

func TestTemplatesDuplicateAndRecycleBin(t *testing.T) {
	ts, _ := setupTestServer(t)

	// Built-in templates >= 7 (blank + 6 business templates)
	tplResp := doJSON(t, http.MethodGet, ts.URL+"/api/templates", "dta_alice", nil)
	var tplData struct {
		BuiltIn []model.TemplateItem `json:"builtIn"`
		Custom  []model.TemplateItem `json:"custom"`
	}
	_ = json.NewDecoder(tplResp.Body).Decode(&tplData)
	_ = tplResp.Body.Close()
	if tplResp.StatusCode != http.StatusOK || len(tplData.BuiltIn) < 7 {
		t.Fatalf("expected >=7 built-in templates, got status=%d count=%d", tplResp.StatusCode, len(tplData.BuiltIn))
	}

	// Create board from swimlane template
	bResp := doJSON(t, http.MethodPost, ts.URL+"/api/boards", "dta_bob", map[string]any{
		"title":    "Release Flow",
		"template": "swimlane",
	})
	var bData struct {
		Board model.BoardDetail `json:"board"`
	}
	_ = json.NewDecoder(bResp.Body).Decode(&bData)
	_ = bResp.Body.Close()
	if bResp.StatusCode != http.StatusCreated || bData.Board.ElementCount == 0 {
		t.Fatalf("create from swimlane failed: %d count=%d", bResp.StatusCode, bData.Board.ElementCount)
	}

	// Save board as custom template
	ctResp := doJSON(t, http.MethodPost, ts.URL+"/api/templates", "dta_bob", map[string]any{
		"name":          "Our Team Flow",
		"description":   "Reusable release lane",
		"scope":         "team",
		"sourceBoardId": bData.Board.ID,
	})
	var ctData struct {
		Template model.TemplateItem `json:"template"`
	}
	_ = json.NewDecoder(ctResp.Body).Decode(&ctData)
	_ = ctResp.Body.Close()
	if ctResp.StatusCode != http.StatusCreated || ctData.Template.ElementCount != bData.Board.ElementCount {
		t.Fatalf("create custom template failed: %d", ctResp.StatusCode)
	}

	// Instantiate board from custom template
	cbResp := doJSON(t, http.MethodPost, ts.URL+"/api/boards", "dta_carol", map[string]any{
		"title":            "Q3 Flow",
		"customTemplateId": ctData.Template.ID,
	})
	var cbData struct {
		Board model.BoardDetail `json:"board"`
	}
	_ = json.NewDecoder(cbResp.Body).Decode(&cbData)
	_ = cbResp.Body.Close()
	if cbResp.StatusCode != http.StatusCreated || cbData.Board.ElementCount != bData.Board.ElementCount {
		t.Fatalf("create from custom template failed: %d", cbResp.StatusCode)
	}

	// Duplicate board
	dupResp := doJSON(t, http.MethodPost, ts.URL+"/api/boards/"+bData.Board.ID+"/duplicate", "dta_carol", map[string]any{
		"title": "Release Flow Copy",
	})
	var dupData struct {
		Board model.BoardDetail `json:"board"`
	}
	_ = json.NewDecoder(dupResp.Body).Decode(&dupData)
	_ = dupResp.Body.Close()
	if dupResp.StatusCode != http.StatusCreated || dupData.Board.ID == bData.Board.ID || dupData.Board.ElementCount != bData.Board.ElementCount {
		t.Fatalf("duplicate failed: %d", dupResp.StatusCode)
	}

	// Soft delete -> appears in trash -> restore -> permanent delete
	delResp := doJSON(t, http.MethodDelete, ts.URL+"/api/boards/"+dupData.Board.ID, "dta_carol", nil)
	_ = delResp.Body.Close()
	if delResp.StatusCode != http.StatusOK {
		t.Fatalf("soft delete failed: %d", delResp.StatusCode)
	}

	trashResp := doJSON(t, http.MethodGet, ts.URL+"/api/boards?trash=true", "dta_carol", nil)
	var trashData struct {
		Boards     []model.BoardSummary `json:"boards"`
		TrashCount int                  `json:"trashCount"`
	}
	_ = json.NewDecoder(trashResp.Body).Decode(&trashData)
	_ = trashResp.Body.Close()
	if trashData.TrashCount != 1 || len(trashData.Boards) != 1 {
		t.Fatalf("expected 1 board in trash, got count=%d len=%d", trashData.TrashCount, len(trashData.Boards))
	}

	restResp := doJSON(t, http.MethodPost, ts.URL+"/api/boards/"+dupData.Board.ID+"/restore", "dta_carol", nil)
	_ = restResp.Body.Close()
	if restResp.StatusCode != http.StatusOK {
		t.Fatalf("restore from trash failed: %d", restResp.StatusCode)
	}

	permResp := doJSON(t, http.MethodDelete, ts.URL+"/api/boards/"+dupData.Board.ID+"/permanent", "dta_carol", nil)
	_ = permResp.Body.Close()
	if permResp.StatusCode != http.StatusOK {
		t.Fatalf("permanent delete failed: %d", permResp.StatusCode)
	}

	goneResp := doJSON(t, http.MethodGet, ts.URL+"/api/boards/"+dupData.Board.ID, "dta_carol", nil)
	_ = goneResp.Body.Close()
	if goneResp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 after permanent delete, got %d", goneResp.StatusCode)
	}
}

func TestPermissionsAndGuestPasscodeShareAndWS(t *testing.T) {
	ts, _ := setupTestServer(t)

	// Bob creates a readonly board with NO extra editors
	bResp := doJSON(t, http.MethodPost, ts.URL+"/api/boards", "dta_bob", map[string]any{
		"title":      "Restricted Board",
		"accessMode": "readonly",
		"editorIds":  []int64{},
	})
	var bData struct {
		Board model.BoardDetail `json:"board"`
	}
	_ = json.NewDecoder(bResp.Body).Decode(&bData)
	_ = bResp.Body.Close()
	boardID := bData.Board.ID

	// Carol (not creator, not admin, not in editorIds) CANNOT save scene -> 403
	forbidSave := doJSON(t, http.MethodPut, ts.URL+"/api/boards/"+boardID+"/scene", "dta_carol", map[string]any{
		"elements": []map[string]any{{"id": "e1", "type": "rectangle"}},
	})
	_ = forbidSave.Body.Close()
	if forbidSave.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for readonly viewer Carol, got %d", forbidSave.StatusCode)
	}

	// Carol connecting via WS gets canEdit=false and her scene_update is rejected with error=readonly
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws/boards/" + boardID
	cCarol, _, err := websocket.Dial(ctx, wsURL, nil)
	if err != nil {
		t.Fatalf("dial carol: %v", err)
	}
	defer func() { _ = cCarol.CloseNow() }()
	_ = cCarol.Write(ctx, websocket.MessageText, []byte(`{"type":"auth","token":"dta_carol"}`))
	_, rawW, _ := cCarol.Read(ctx)
	var wCarol hub.OutboundMessage
	_ = json.Unmarshal(rawW, &wCarol)
	if wCarol.Type != "welcome" || wCarol.CanEdit {
		t.Fatalf("expected Carol canEdit=false, got %+v", wCarol)
	}
	_ = cCarol.Write(ctx, websocket.MessageText, []byte(`{"type":"scene_update","elements":[{"id":"bad"}]}`))
	_, rawErr, _ := cCarol.Read(ctx)
	var errMsg hub.OutboundMessage
	_ = json.Unmarshal(rawErr, &errMsg)
	if errMsg.Type != "error" || errMsg.Error != "readonly" {
		t.Fatalf("expected readonly ws error, got %+v", errMsg)
	}

	// Bob whitelists Carol as editor -> now Carol CAN save
	patchResp := doJSON(t, http.MethodPatch, ts.URL+"/api/boards/"+boardID, "dta_bob", map[string]any{
		"editorIds": []int64{3},
	})
	_ = patchResp.Body.Close()
	if patchResp.StatusCode != http.StatusOK {
		t.Fatalf("whitelist carol failed: %d", patchResp.StatusCode)
	}
	allowSave := doJSON(t, http.MethodPut, ts.URL+"/api/boards/"+boardID+"/scene", "dta_carol", map[string]any{
		"elements": []map[string]any{{"id": "e1", "type": "rectangle", "x": 10, "y": 10, "width": 80, "height": 40}},
	})
	_ = allowSave.Body.Close()
	if allowSave.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 after whitelisting Carol, got %d", allowSave.StatusCode)
	}

	// Bob enables public share in "comment" mode with passcode "secret99"
	shResp := doJSON(t, http.MethodPatch, ts.URL+"/api/boards/"+boardID+"/share", "dta_bob", map[string]any{
		"enabled":  true,
		"mode":     "comment",
		"password": "secret99",
	})
	var shData struct {
		ShareToken       string `json:"shareToken"`
		ShareMode        string `json:"shareMode"`
		ShareHasPassword bool   `json:"shareHasPassword"`
	}
	_ = json.NewDecoder(shResp.Body).Decode(&shData)
	_ = shResp.Body.Close()
	if !shData.ShareHasPassword || shData.ShareMode != "comment" {
		t.Fatalf("unexpected share config: %+v", shData)
	}
	tok := shData.ShareToken

	// Public GET without passcode returns requiresPassword=true and no elements
	lockedResp := doJSON(t, http.MethodGet, ts.URL+"/api/public/boards/"+tok, "", nil)
	var lockedData struct {
		Board model.PublicBoard `json:"board"`
	}
	_ = json.NewDecoder(lockedResp.Body).Decode(&lockedData)
	_ = lockedResp.Body.Close()
	if !lockedData.Board.RequiresPassword || len(lockedData.Board.Elements) != 0 {
		t.Fatalf("expected locked board without elements, got %+v", lockedData.Board)
	}

	// Wrong passcode -> 403
	badVer := doJSON(t, http.MethodPost, ts.URL+"/api/public/boards/"+tok+"/verify", "", map[string]any{"password": "wrong"})
	_ = badVer.Body.Close()
	if badVer.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 on wrong passcode, got %d", badVer.StatusCode)
	}

	// Valid passcode -> returns signed ticket
	okVer := doJSON(t, http.MethodPost, ts.URL+"/api/public/boards/"+tok+"/verify", "", map[string]any{"password": "secret99"})
	var verData struct {
		Verified bool   `json:"verified"`
		Ticket   string `json:"ticket"`
	}
	_ = json.NewDecoder(okVer.Body).Decode(&verData)
	_ = okVer.Body.Close()
	if !verData.Verified || verData.Ticket == "" {
		t.Fatalf("expected valid ticket, got %+v", verData)
	}
	guestHeaders := map[string]string{"X-Share-Ticket": verData.Ticket}

	// Guest can fetch board & post comment, but CANNOT edit scene in comment mode
	pubOK := doJSONHeaders(t, http.MethodGet, ts.URL+"/api/public/boards/"+tok, "", guestHeaders, nil)
	var pubBoard struct {
		Board model.PublicBoard `json:"board"`
	}
	_ = json.NewDecoder(pubOK.Body).Decode(&pubBoard)
	_ = pubOK.Body.Close()
	if pubBoard.Board.RequiresPassword || len(pubBoard.Board.Elements) == 0 {
		t.Fatalf("expected unlocked board with elements")
	}

	gCm := doJSONHeaders(t, http.MethodPost, ts.URL+"/api/public/boards/"+tok+"/comments", "", guestHeaders, map[string]any{
		"guestName": "External Reviewer",
		"content":   "Great architecture!",
	})
	_ = gCm.Body.Close()
	if gCm.StatusCode != http.StatusCreated {
		t.Fatalf("guest comment failed: %d", gCm.StatusCode)
	}

	gEditForbid := doJSONHeaders(t, http.MethodPut, ts.URL+"/api/public/boards/"+tok+"/scene", "", guestHeaders, map[string]any{
		"elements": []map[string]any{{"id": "g1"}},
	})
	_ = gEditForbid.Body.Close()
	if gEditForbid.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 guest edit in comment mode, got %d", gEditForbid.StatusCode)
	}

	// Upgrade share mode to "edit" -> guest can save scene & join live WS room with Bob
	_ = doJSON(t, http.MethodPatch, ts.URL+"/api/boards/"+boardID+"/share", "dta_bob", map[string]any{"mode": "edit"})
	gEditOK := doJSONHeaders(t, http.MethodPut, ts.URL+"/api/public/boards/"+tok+"/scene", "", guestHeaders, map[string]any{
		"guestName": "Partner",
		"elements":  []map[string]any{{"id": "g1", "type": "rectangle", "x": 0, "y": 0, "width": 50, "height": 50}},
	})
	_ = gEditOK.Body.Close()
	if gEditOK.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 guest edit in edit mode, got %d", gEditOK.StatusCode)
	}

	// Guest WS connects to same board room and broadcasts to Bob
	cBob, _, err := websocket.Dial(ctx, wsURL, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cBob.CloseNow() }()
	_ = cBob.Write(ctx, websocket.MessageText, []byte(`{"type":"auth","token":"dta_bob"}`))
	_, _, _ = cBob.Read(ctx) // welcome

	guestWSURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws/public/boards/" + tok
	cGuest, _, err := websocket.Dial(ctx, guestWSURL, nil)
	if err != nil {
		t.Fatalf("dial guest ws: %v", err)
	}
	defer func() { _ = cGuest.CloseNow() }()
	authFrame, _ := json.Marshal(map[string]any{
		"type":      "guest_auth",
		"ticket":    verData.Ticket,
		"guestName": "Partner",
	})
	_ = cGuest.Write(ctx, websocket.MessageText, authFrame)
	_, gWelcomeRaw, err := cGuest.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var gWelcome hub.OutboundMessage
	_ = json.Unmarshal(gWelcomeRaw, &gWelcome)
	if gWelcome.Type != "welcome" || !gWelcome.CanEdit {
		t.Fatalf("expected guest welcome with canEdit=true, got %+v", gWelcome)
	}
}
