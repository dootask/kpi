package httpapi

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"testing"

	"github.com/dootask/reconcile/internal/auth"
	"github.com/dootask/reconcile/internal/config"
	"github.com/dootask/reconcile/internal/db"
	"github.com/dootask/reconcile/internal/model"
)

type testEnv struct {
	srv *Server
	db  *sql.DB
}

func newTestEnv(t *testing.T, skipSeed bool) *testEnv {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "reconcile_test.db")
	database, err := db.Open(db.Options{
		Path:     dbPath,
		SkipSeed: skipSeed,
	})
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })

	cfg := &config.Config{
		Port:              "3000",
		DBPath:            dbPath,
		StaticDir:         t.TempDir(),
		Version:           "0.1.0",
		SkipSeed:          skipSeed,
		AdminUserIDs:      []int64{1},
		SupervisorUserIDs: []int64{2},
		AccountantUserIDs: []int64{3, 4},
		CashierUserIDs:    []int64{5},
	}

	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "tok-admin":
			return &model.User{ID: 1, Nickname: "Admin", IsSystemAdmin: true}, nil
		case "tok-supervisor":
			return &model.User{ID: 2, Nickname: "Supervisor"}, nil
		case "tok-acc-1":
			return &model.User{ID: 3, Nickname: "Accountant A"}, nil
		case "tok-acc-2":
			return &model.User{ID: 4, Nickname: "Accountant B"}, nil
		case "tok-cashier":
			return &model.User{ID: 5, Nickname: "Cashier"}, nil
		case "tok-sales":
			return &model.User{ID: 6, Nickname: "Sales Rep"}, nil
		default:
			return nil, sql.ErrNoRows
		}
	}

	authenticator := auth.NewAuthenticator(cfg, database, verifier)
	srv := NewServer(cfg, database, authenticator)
	return &testEnv{srv: srv, db: database}
}

func (e *testEnv) doJSON(t *testing.T, method, path, token string, body any, headers ...[2]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("marshal body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for _, h := range headers {
		req.Header.Set(h[0], h[1])
	}
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	return rec
}

// Blocker 1: 到账 997 = 600 + 400 − 手续费 3 核平 (and reversal restores balances cleanly!)
func TestBlocker1_Receipt997Equals600Plus400MinusFee3(t *testing.T) {
	env := newTestEnv(t, false)

	// 1. Suggest matches for bl-1001 (997.00 CNY)
	rec := env.doJSON(t, "GET", "/api/matches/suggest?bank_line_id=bl-1001", "tok-acc-1", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("suggest status=%d body=%s", rec.Code, rec.Body.String())
	}
	var sugResp struct {
		Suggestions []struct {
			BankLineID      string `json:"bank_line_id"`
			AutoConfirmable bool   `json:"auto_confirmable"`
			NonZeroVariance bool   `json:"non_zero_variance"`
			Candidates      []struct {
				OpenItemIDs       []string `json:"open_item_ids"`
				MatchType         string   `json:"match_type"`
				VarianceCents     int64    `json:"variance_cents"`
				SuggestedAdjCat   string   `json:"suggested_adjustment_category"`
				SuggestedAdjCents int64    `json:"suggested_adjustment_cents"`
			} `json:"candidates"`
		} `json:"suggestions"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &sugResp); err != nil {
		t.Fatalf("decode suggest: %v", err)
	}
	if len(sugResp.Suggestions) != 1 || len(sugResp.Suggestions[0].Candidates) == 0 {
		t.Fatalf("expected candidates for bl-1001, got: %s", rec.Body.String())
	}
	s0 := sugResp.Suggestions[0]
	if s0.AutoConfirmable {
		t.Fatal("non-zero variance (fee -3.00) must NEVER be auto_confirmable")
	}
	if !s0.NonZeroVariance {
		t.Fatal("expected non_zero_variance=true for 997 vs 600+400")
	}
	top := s0.Candidates[0]
	if len(top.OpenItemIDs) != 2 || top.VarianceCents != -300 || top.SuggestedAdjCat != "bank_fee" || top.SuggestedAdjCents != -300 {
		t.Fatalf("expected 600+400 with -300 bank_fee, got: %+v", top)
	}

	// 2. Preview allocation: 99700 = 60000 + 40000 + (-300) + 0
	prevReq := map[string]any{
		"bank_line_id": "bl-1001",
		"items": []map[string]any{
			{"open_item_id": "oi-1001-a", "amount_cents": 60000},
			{"open_item_id": "oi-1001-b", "amount_cents": 40000},
		},
		"adjustments": []map[string]any{
			{"category": "bank_fee", "signed_amount_cents": -300, "reason": "支付渠道千分之三手续费"},
		},
	}
	prevRec := env.doJSON(t, "POST", "/api/allocations/preview", "tok-acc-1", prevReq)
	if prevRec.Code != http.StatusOK {
		t.Fatalf("preview status=%d body=%s", prevRec.Code, prevRec.Body.String())
	}
	var prevOut struct {
		Valid                   bool   `json:"valid"`
		ResultingRemainingCents int64  `json:"resulting_remaining_cents"`
		ResultingStatus         string `json:"resulting_status"`
	}
	_ = json.Unmarshal(prevRec.Body.Bytes(), &prevOut)
	if !prevOut.Valid || prevOut.ResultingRemainingCents != 0 || prevOut.ResultingStatus != "reconciled" {
		t.Fatalf("expected valid balanced preview, got %+v", prevOut)
	}

	// 3. Commit allocation
	prevReq["note"] = "订单 ORD-202612-1001 核销：997 = 600 + 400 - 手续费 3"
	commitRec := env.doJSON(t, "POST", "/api/allocations", "tok-acc-1", prevReq, [2]string{"Idempotency-Key", "idem-997-1"})
	if commitRec.Code != http.StatusCreated {
		t.Fatalf("commit status=%d body=%s", commitRec.Code, commitRec.Body.String())
	}
	var commitOut struct {
		BankLine struct {
			AmountCents    int64  `json:"amount_cents"`
			AllocatedCents int64  `json:"allocated_cents"`
			AdjustedCents  int64  `json:"adjusted_cents"`
			RemainingCents int64  `json:"remaining_cents"`
			Status         string `json:"status"`
		} `json:"bank_line"`
		Allocations []model.Allocation `json:"allocations"`
	}
	_ = json.Unmarshal(commitRec.Body.Bytes(), &commitOut)
	if commitOut.BankLine.AmountCents != 99700 || commitOut.BankLine.AllocatedCents != 100000 ||
		commitOut.BankLine.AdjustedCents != -300 || commitOut.BankLine.RemainingCents != 0 ||
		commitOut.BankLine.Status != "reconciled" {
		t.Fatalf("balance invariant failed: %+v", commitOut.BankLine)
	}

	// Verify idempotency replay with same key + same payload
	replayRec := env.doJSON(t, "POST", "/api/allocations", "tok-acc-1", prevReq, [2]string{"Idempotency-Key", "idem-997-1"})
	if replayRec.Code != http.StatusCreated || replayRec.Header().Get("X-Idempotency-Replayed") != "true" {
		t.Fatalf("expected idempotency replay, got status=%d header=%q", replayRec.Code, replayRec.Header().Get("X-Idempotency-Replayed"))
	}

	// Verify idempotency conflict with same key + different payload
	prevReq["note"] = "tampered"
	conflictRec := env.doJSON(t, "POST", "/api/allocations", "tok-acc-1", prevReq, [2]string{"Idempotency-Key", "idem-997-1"})
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 for reused idempotency key with different payload, got %d", conflictRec.Code)
	}

	// 4. Reverse first allocation -> must create reversal counter-entry (-60000)
	revRec := env.doJSON(t, "POST", "/api/allocations/"+commitOut.Allocations[0].ID+"/reverse", "tok-acc-1", map[string]string{"reason": "测试冲正"})
	if revRec.Code != http.StatusOK {
		t.Fatalf("reverse status=%d body=%s", revRec.Code, revRec.Body.String())
	}
	var revOut struct {
		Reversed          bool  `json:"reversed"`
		SignedAmountCents int64 `json:"signed_amount_cents"`
	}
	_ = json.Unmarshal(revRec.Body.Bytes(), &revOut)
	if !revOut.Reversed || revOut.SignedAmountCents != -60000 {
		t.Fatalf("expected reversal -60000, got %+v", revOut)
	}
}

// Blocker 2: 同额两候选不误配（不自动入账）
func TestBlocker2_AmbiguousSameAmountCandidatesNeverAutoPost(t *testing.T) {
	env := newTestEnv(t, false)

	// bl-3001 (5,000.00 CNY 星辰科技有限公司) has two identical-score candidates: oi-3001 and oi-3002
	rec := env.doJSON(t, "GET", "/api/matches/suggest?bank_line_id=bl-3001", "tok-acc-1", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("suggest status=%d body=%s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Suggestions []struct {
			Ambiguous       bool   `json:"ambiguous"`
			AutoConfirmable bool   `json:"auto_confirmable"`
			BlockReason     string `json:"block_reason"`
			Candidates      []any  `json:"candidates"`
		} `json:"suggestions"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	if len(resp.Suggestions) != 1 {
		t.Fatalf("expected 1 suggestion block")
	}
	s := resp.Suggestions[0]
	if !s.Ambiguous || s.AutoConfirmable || len(s.Candidates) < 2 {
		t.Fatalf("expected ambiguous=true auto_confirmable=false >=2 candidates, got: %+v", s)
	}

	// Run batch-confirm on both bl-2001 (unique exact) and bl-3001 (ambiguous tie)
	batchRec := env.doJSON(t, "POST", "/api/allocations/batch-confirm", "tok-acc-1", map[string]any{
		"bank_line_ids": []string{"bl-2001", "bl-3001"},
	})
	if batchRec.Code != http.StatusOK {
		t.Fatalf("batch-confirm status=%d body=%s", batchRec.Code, batchRec.Body.String())
	}
	var bOut struct {
		ConfirmedCount int `json:"confirmed_count"`
		SkippedCount   int `json:"skipped_count"`
	}
	_ = json.Unmarshal(batchRec.Body.Bytes(), &bOut)
	if bOut.ConfirmedCount != 1 || bOut.SkippedCount != 1 {
		t.Fatalf("expected 1 confirmed (bl-2001) and 1 skipped (bl-3001), got %+v body=%s", bOut, batchRec.Body.String())
	}

	// Verify bl-3001 remained untouched
	var rem int64
	_ = env.db.QueryRow(`SELECT remaining_cents FROM bank_lines WHERE id = 'bl-3001'`).Scan(&rem)
	if rem != 500000 {
		t.Fatalf("ambiguous line bl-3001 should not be auto-posted; remaining=%d", rem)
	}
}

// Blocker 3: 两人并发核销同笔仅一人成功（另一人 409 冲突）
func TestBlocker3_ConcurrentAllocationOnlyOneSucceeds(t *testing.T) {
	env := newTestEnv(t, false)

	payload := map[string]any{
		"bank_line_id": "bl-2001",
		"items": []map[string]any{
			{"open_item_id": "oi-2001", "amount_cents": 1280000},
		},
		"note": "concurrent match attempt",
	}

	var wg sync.WaitGroup
	codes := make([]int, 2)
	tokens := []string{"tok-acc-1", "tok-acc-2"}
	start := make(chan struct{})

	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-start
			rec := env.doJSON(t, "POST", "/api/allocations", tokens[idx], payload)
			codes[idx] = rec.Code
		}(i)
	}
	close(start)
	wg.Wait()

	createdCnt, conflictCnt := 0, 0
	for _, c := range codes {
		if c == http.StatusCreated {
			createdCnt++
		} else if c == http.StatusConflict {
			conflictCnt++
		}
	}
	if createdCnt != 1 || conflictCnt != 1 {
		t.Fatalf("expected strictly 1x 201 and 1x 409 on concurrent allocation, got codes=%v", codes)
	}

	// Verify open item and bank line are settled cleanly without negative remaining
	var lineRem, itemRem int64
	_ = env.db.QueryRow(`SELECT remaining_cents FROM bank_lines WHERE id = 'bl-2001'`).Scan(&lineRem)
	_ = env.db.QueryRow(`SELECT remaining_cents FROM open_items WHERE id = 'oi-2001'`).Scan(&itemRem)
	if lineRem != 0 || itemRem != 0 {
		t.Fatalf("expected 0 remaining on both sides, got lineRem=%d itemRem=%d", lineRem, itemRem)
	}
}

// Blocker 4: 重复导入同文件/同银行交易号不翻倍
func TestBlocker4_DuplicateImportFileAndTxNoNeverDoubles(t *testing.T) {
	env := newTestEnv(t, false)

	csv1 := "交易日期,流水号,对方户名,摘要,支出金额,收入金额\n" +
		"2026-12-22,ICBC-DUP-001,华光电子有限公司,货款,,2500.00\n" +
		"2026-12-22,,华光电子有限公司,无流水号真实双笔,,1200.00\n" +
		"2026-12-22,,华光电子有限公司,无流水号真实双笔,,1200.00\n"

	// 1st commit
	req1 := map[string]any{
		"account_id":  "acc-cny-icbc",
		"source_type": "bank",
		"file_name":   "icbc_dup_test.csv",
		"content":     csv1,
	}
	r1 := env.doJSON(t, "POST", "/api/imports/commit", "tok-cashier", req1)
	if r1.Code != http.StatusOK {
		t.Fatalf("1st import status=%d body=%s", r1.Code, r1.Body.String())
	}
	var res1 struct {
		DuplicateFile    bool `json:"duplicate_file"`
		InsertedRows     int  `json:"inserted_rows"`
		SuspectedDupRows int  `json:"suspected_dup_rows"`
	}
	_ = json.Unmarshal(r1.Body.Bytes(), &res1)
	if res1.DuplicateFile || res1.InsertedRows != 3 || res1.SuspectedDupRows != 1 {
		t.Fatalf("expected 3 inserted (1 suspected dup without tx_no), got %+v", res1)
	}

	// 2nd commit with EXACT same file -> blocked by file_hash, 0 inserted
	r2 := env.doJSON(t, "POST", "/api/imports/commit", "tok-cashier", req1)
	if r2.Code != http.StatusOK {
		t.Fatalf("2nd import status=%d", r2.Code)
	}
	var res2 struct {
		DuplicateFile bool `json:"duplicate_file"`
		InsertedRows  int  `json:"inserted_rows"`
	}
	_ = json.Unmarshal(r2.Body.Bytes(), &res2)
	if !res2.DuplicateFile || res2.InsertedRows != 0 {
		t.Fatalf("duplicate file must not insert rows; got %+v", res2)
	}

	// 3rd commit with DIFFERENT file content containing same bank_tx_no + 1 new tx_no -> only 1 new inserted
	csv2 := "交易日期,流水号,对方户名,摘要,支出金额,收入金额\n" +
		"2026-12-22,ICBC-DUP-001,华光电子有限公司,重复交易号,,2500.00\n" +
		"2026-12-23,ICBC-NEW-002,华光电子有限公司,新增流水,,3000.00\n"
	r3 := env.doJSON(t, "POST", "/api/imports/commit", "tok-cashier", map[string]any{
		"account_id":  "acc-cny-icbc",
		"source_type": "bank",
		"file_name":   "icbc_partial_dup.csv",
		"content":     csv2,
	})
	var res3 struct {
		InsertedRows int `json:"inserted_rows"`
		SkippedRows  int `json:"skipped_rows"`
	}
	_ = json.Unmarshal(r3.Body.Bytes(), &res3)
	if res3.InsertedRows != 1 || res3.SkippedRows != 1 {
		t.Fatalf("duplicate bank_tx_no must be skipped (1 inserted, 1 skipped), got %+v", res3)
	}
}

// Blocker 5: 期初差 1 分或余额不平不得关账
func TestBlocker5_PeriodCloseBlockedOnOneCentOpeningOrVariance(t *testing.T) {
	env := newTestEnv(t, false)

	// Case A: Opening balance off by 1 cent (+1 minor unit) on per-icbc-2026-12
	// Expected opening from closed 2026-11 is 50000000; set 50000001
	upd1 := env.doJSON(t, "PUT", "/api/periods/per-icbc-2026-12", "tok-acc-1", map[string]any{
		"opening_balance_cents":   50000001,
		"statement_closing_cents": 57660001,
		"book_closing_cents":      55000001,
	})
	if upd1.Code != http.StatusOK {
		t.Fatalf("update period failed: %d %s", upd1.Code, upd1.Body.String())
	}
	close1 := env.doJSON(t, "POST", "/api/periods/per-icbc-2026-12/close", "tok-supervisor", map[string]any{})
	if close1.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 when opening differs by 1 cent, got %d body=%s", close1.Code, close1.Body.String())
	}

	// Case B: Fix opening to 50000000, but make book closing unbalanced by 1 cent (54999999)
	_ = env.doJSON(t, "PUT", "/api/periods/per-icbc-2026-12", "tok-acc-1", map[string]any{
		"opening_balance_cents":   50000000,
		"statement_closing_cents": 57660000,
		"book_closing_cents":      54999999,
	})
	close2 := env.doJSON(t, "POST", "/api/periods/per-icbc-2026-12/close", "tok-supervisor", map[string]any{})
	if close2.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 when variance != 0, got %d body=%s", close2.Code, close2.Body.String())
	}

	// Case C: Non-supervisor (accountant) forbidden from closing
	_ = env.doJSON(t, "PUT", "/api/periods/per-icbc-2026-12", "tok-acc-1", map[string]any{
		"opening_balance_cents":   50000000,
		"statement_closing_cents": 57660000,
		"book_closing_cents":      55000000,
	})
	closeForbidden := env.doJSON(t, "POST", "/api/periods/per-icbc-2026-12/close", "tok-acc-1", map[string]any{})
	if closeForbidden.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for accountant trying to close period, got %d", closeForbidden.Code)
	}

	// Case D: Fully balanced period closed by supervisor succeeds, and reopen requires reason
	closeOK := env.doJSON(t, "POST", "/api/periods/per-icbc-2026-12/close", "tok-supervisor", map[string]any{
		"variance_note": "复核无误",
	})
	if closeOK.Code != http.StatusOK {
		t.Fatalf("expected 200 closing balanced period, got %d body=%s", closeOK.Code, closeOK.Body.String())
	}
	reopenNoReason := env.doJSON(t, "POST", "/api/periods/per-icbc-2026-12/reopen", "tok-supervisor", map[string]any{"reason": ""})
	if reopenNoReason.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 when reopen reason empty, got %d", reopenNoReason.Code)
	}
	reopenOK := env.doJSON(t, "POST", "/api/periods/per-icbc-2026-12/reopen", "tok-supervisor", map[string]any{"reason": "补录跨期回单"})
	if reopenOK.Code != http.StatusOK {
		t.Fatalf("expected 200 reopening with reason, got %d", reopenOK.Code)
	}
}

func TestCrossCurrencyForbiddenAndAuthAndSkipSeed(t *testing.T) {
	// SkipSeed=true must start completely empty
	emptyEnv := newTestEnv(t, true)
	accRec := emptyEnv.doJSON(t, "GET", "/api/accounts", "tok-admin", nil)
	if accRec.Code != http.StatusOK {
		t.Fatalf("accounts status=%d", accRec.Code)
	}
	var accList struct {
		Accounts []model.Account `json:"accounts"`
	}
	_ = json.Unmarshal(accRec.Body.Bytes(), &accList)
	if len(accList.Accounts) != 0 {
		t.Fatalf("RECONCILE_SKIP_SEED=true must start with 0 accounts, got %d", len(accList.Accounts))
	}

	// Missing bearer token -> 401
	unauth := emptyEnv.doJSON(t, "GET", "/api/me", "", nil)
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", unauth.Code)
	}

	// Cross-currency settlement blocked in v1 (USD bank line bl-7001 vs CNY open item oi-2001)
	env := newTestEnv(t, false)
	fxRec := env.doJSON(t, "POST", "/api/allocations", "tok-acc-1", map[string]any{
		"bank_line_id": "bl-7001",
		"items":        []map[string]any{{"open_item_id": "oi-2001", "amount_cents": 420000}},
	})
	if fxRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 blocking cross-currency settlement, got %d body=%s", fxRec.Code, fxRec.Body.String())
	}

	// Sales user cannot reconcile
	salesRec := env.doJSON(t, "POST", "/api/allocations", "tok-sales", map[string]any{
		"bank_line_id": "bl-2001",
		"items":        []map[string]any{{"open_item_id": "oi-2001", "amount_cents": 1280000}},
	})
	if salesRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for sales user reconciling, got %d", salesRec.Code)
	}
}
