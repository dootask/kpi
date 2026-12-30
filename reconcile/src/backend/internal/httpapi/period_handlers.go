package httpapi

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/reconcile/internal/auth"
	"github.com/dootask/reconcile/internal/exporter"
	"github.com/dootask/reconcile/internal/model"
	"github.com/google/uuid"
)

type AgingBucket struct {
	Label       string `json:"label"`
	Count       int    `json:"count"`
	AmountCents int64  `json:"amount_cents"`
}

type PeriodVarianceResponse struct {
	Period                model.Period    `json:"period"`
	Account               model.Account   `json:"account"`
	ExpectedOpeningCents  int64           `json:"expected_opening_cents"`
	OpeningDiffCents      int64           `json:"opening_diff_cents"`
	PeriodNetInflowCents  int64           `json:"period_net_inflow_cents"`
	ComputedClosingCents  int64           `json:"computed_closing_cents"`
	StatementDiffCents    int64           `json:"statement_diff_cents"`
	BankInTransitCents    int64           `json:"bank_in_transit_cents"`
	BookInTransitCents    int64           `json:"book_in_transit_cents"`
	AdjustedBankCents     int64           `json:"adjusted_bank_cents"`
	AdjustedBookCents     int64           `json:"adjusted_book_cents"`
	VarianceCents         int64           `json:"variance_cents"`
	CanClose              bool            `json:"can_close"`
	CloseBlockers         []string        `json:"close_blockers"`
	UnmatchedLines        []model.BankLine `json:"unmatched_lines"`
	ClaimingAging         []AgingBucket   `json:"claiming_aging"`
	TotalLines            int             `json:"total_lines"`
	ReconciledLines       int             `json:"reconciled_lines"`
}

func (s *Server) computePeriodVariance(periodID string) (*PeriodVarianceResponse, error) {
	var p model.Period
	err := s.db.QueryRow(
		`SELECT id, account_id, period_key, status, opening_balance_cents, expected_opening_cents,
		 statement_closing_cents, book_closing_cents, bank_in_transit_cents, book_in_transit_cents,
		 variance_cents, variance_note, unmatched_snapshot_json, closed_by, closed_by_name, closed_at,
		 reviewed_by, reviewed_by_name, reviewed_at, last_adjusted_by, reopen_reason, reopened_by, reopened_at, version, updated_at
		 FROM periods WHERE id = ?`, periodID,
	).Scan(
		&p.ID, &p.AccountID, &p.PeriodKey, &p.Status, &p.OpeningBalanceCents, &p.ExpectedOpeningCents,
		&p.StatementClosingCents, &p.BookClosingCents, &p.BankInTransitCents, &p.BookInTransitCents,
		&p.VarianceCents, &p.VarianceNote, &p.UnmatchedSnapshotJSON, &p.ClosedBy, &p.ClosedByName, &p.ClosedAt,
		&p.ReviewedBy, &p.ReviewedByName, &p.ReviewedAt, &p.LastAdjustedBy, &p.ReopenReason, &p.ReopenedBy, &p.ReopenedAt, &p.Version, &p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	var acc model.Account
	err = s.db.QueryRow(
		`SELECT id, entity_name, name, bank_name, account_no, account_type, currency, minor_unit, opening_balance_cents, status, department_id, version, created_at, updated_at
		 FROM accounts WHERE id = ?`, p.AccountID,
	).Scan(&acc.ID, &acc.EntityName, &acc.Name, &acc.BankName, &acc.AccountNo, &acc.AccountType, &acc.Currency, &acc.MinorUnit, &acc.OpeningBalanceCents, &acc.Status, &acc.DepartmentID, &acc.Version, &acc.CreatedAt, &acc.UpdatedAt)
	if err != nil {
		return nil, err
	}
	acc.AccountNoMasked = model.MaskAccountNo(acc.AccountNo)
	p.AccountName = acc.Name
	p.AccountNoMasked = acc.AccountNoMasked
	p.Currency = acc.Currency

	// Determine expected opening balance from immediately preceding closed period (or account opening balance)
	expectedOpening := acc.OpeningBalanceCents
	var prevClosing int64
	if err := s.db.QueryRow(
		`SELECT statement_closing_cents FROM periods WHERE account_id = ? AND period_key < ? ORDER BY period_key DESC LIMIT 1`,
		p.AccountID, p.PeriodKey,
	).Scan(&prevClosing); err == nil {
		expectedOpening = prevClosing
	}

	// Calculate period net inflow & unmatched bank lines
	allLines, _ := s.queryBankLines("bl.account_id = ? AND bl.period_key = ?", []any{p.AccountID, p.PeriodKey}, 5000)
	var netInflow int64
	var bankInTransit int64
	unmatched := []model.BankLine{}
	reconciledCnt := 0

	b07 := AgingBucket{Label: "0-7d"}
	b830 := AgingBucket{Label: "8-30d"}
	b31 := AgingBucket{Label: "31d+"}

	for _, l := range allLines {
		if l.Direction == model.DirectionIn {
			netInflow += l.AmountCents
		} else {
			netInflow -= l.AmountCents
		}
		if l.Status == model.LineStatusReconciled || l.Status == model.LineStatusLocked || l.RemainingCents == 0 {
			reconciledCnt++
		} else {
			unmatched = append(unmatched, l)
			if l.Direction == model.DirectionIn {
				bankInTransit += l.RemainingCents
			} else {
				bankInTransit -= l.RemainingCents
			}
		}
		if l.RemainingCents > 0 && (l.Status == model.LineStatusClaiming || l.AssigneeID > 0) {
			if l.AgingDays <= 7 {
				b07.Count++
				b07.AmountCents += l.RemainingCents
			} else if l.AgingDays <= 30 {
				b830.Count++
				b830.AmountCents += l.RemainingCents
			} else {
				b31.Count++
				b31.AmountCents += l.RemainingCents
			}
		}
	}

	openingDiff := p.OpeningBalanceCents - expectedOpening
	computedClosing := p.OpeningBalanceCents + netInflow
	statementDiff := p.StatementClosingCents - computedClosing

	// Standard Balance Reconciliation Statement (余额调节表):
	// Adjusted Bank Balance = Statement Closing + Book-recorded-not-yet-at-bank (book_in_transit_cents)
	// Adjusted Book Balance = Book Closing + Bank-recorded-not-yet-in-book (bank_in_transit_cents)
	adjustedBank := p.StatementClosingCents + p.BookInTransitCents
	adjustedBook := p.BookClosingCents + bankInTransit
	variance := adjustedBank - adjustedBook

	blockers := []string{}
	if openingDiff != 0 {
		blockers = append(blockers, fmt.Sprintf("期初余额与上期期末相差 %s %s，禁止关账", model.FormatMinorUnits(openingDiff, acc.MinorUnit), acc.Currency))
	}
	if statementDiff != 0 {
		blockers = append(blockers, fmt.Sprintf("银行对账单期末校验不平（期初+净流入与期末差 %s %s），禁止关账", model.FormatMinorUnits(statementDiff, acc.MinorUnit), acc.Currency))
	}
	if variance != 0 {
		blockers = append(blockers, fmt.Sprintf("余额调节表未平（调节后银行与企业差 %s %s），禁止关账", model.FormatMinorUnits(variance, acc.MinorUnit), acc.Currency))
	}

	p.ExpectedOpeningCents = expectedOpening
	p.BankInTransitCents = bankInTransit
	p.VarianceCents = variance

	// Strip full account_no before returning
	accOut := acc
	accOut.AccountNo = ""

	return &PeriodVarianceResponse{
		Period:               p,
		Account:              accOut,
		ExpectedOpeningCents: expectedOpening,
		OpeningDiffCents:     openingDiff,
		PeriodNetInflowCents: netInflow,
		ComputedClosingCents: computedClosing,
		StatementDiffCents:   statementDiff,
		BankInTransitCents:   bankInTransit,
		BookInTransitCents:   p.BookInTransitCents,
		AdjustedBankCents:    adjustedBank,
		AdjustedBookCents:    adjustedBook,
		VarianceCents:        variance,
		CanClose:             len(blockers) == 0 && p.Status != model.PeriodStatusClosed,
		CloseBlockers:        blockers,
		UnmatchedLines:       unmatched,
		ClaimingAging:        []AgingBucket{b07, b830, b31},
		TotalLines:           len(allLines),
		ReconciledLines:      reconciledCnt,
	}, nil
}

func (s *Server) handleListPeriods(w http.ResponseWriter, r *http.Request) {
	accountID := strings.TrimSpace(r.URL.Query().Get("account_id"))
	q := `SELECT id FROM periods`
	args := []any{}
	if accountID != "" && accountID != "all" {
		q += ` WHERE account_id = ?`
		args = append(args, accountID)
	}
	q += ` ORDER BY period_key DESC, account_id ASC`
	rows, err := s.db.Query(q, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	periods := make([]PeriodVarianceResponse, 0, len(ids))
	for _, id := range ids {
		if v, err := s.computePeriodVariance(id); err == nil {
			periods = append(periods, *v)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"periods": periods})
}

func (s *Server) handleCreatePeriod(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant or supervisor role required")
		return
	}
	var req struct {
		AccountID             string `json:"account_id"`
		PeriodKey             string `json:"period_key"`
		OpeningBalanceCents   *int64 `json:"opening_balance_cents"`
		StatementClosingCents int64  `json:"statement_closing_cents"`
		BookClosingCents      int64  `json:"book_closing_cents"`
		BookInTransitCents    int64  `json:"book_in_transit_cents"`
		VarianceNote          string `json:"variance_note"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	if req.AccountID == "" || len(strings.TrimSpace(req.PeriodKey)) != 7 {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "account_id and period_key (YYYY-MM) are required")
		return
	}
	var accOpen int64
	if err := s.db.QueryRow(`SELECT opening_balance_cents FROM accounts WHERE id = ?`, req.AccountID).Scan(&accOpen); err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "account not found")
		return
	}
	expectedOpen := accOpen
	var prevClose int64
	if s.db.QueryRow(`SELECT statement_closing_cents FROM periods WHERE account_id = ? AND period_key < ? ORDER BY period_key DESC LIMIT 1`, req.AccountID, req.PeriodKey).Scan(&prevClose) == nil {
		expectedOpen = prevClose
	}
	openBal := expectedOpen
	if req.OpeningBalanceCents != nil {
		openBal = *req.OpeningBalanceCents
	}
	now := time.Now().UTC().Format(time.RFC3339)
	id := "per-" + uuid.NewString()[:12]
	_, err := s.db.Exec(
		`INSERT INTO periods (id, account_id, period_key, status, opening_balance_cents, expected_opening_cents, statement_closing_cents, book_closing_cents, book_in_transit_cents, variance_note, version, updated_at)
		 VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, 1, ?)`,
		id, req.AccountID, strings.TrimSpace(req.PeriodKey), openBal, expectedOpen, req.StatementClosingCents, req.BookClosingCents, req.BookInTransitCents, strings.TrimSpace(req.VarianceNote), now,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			writeError(w, http.StatusConflict, "DUPLICATE_PERIOD", "period already exists for this account")
			return
		}
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	v, _ := s.computePeriodVariance(id)
	writeJSON(w, http.StatusCreated, v)
}

// OpenAPI operation: getPeriodVariance
func (s *Server) handleGetPeriodVariance(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	v, err := s.computePeriodVariance(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "period not found")
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func (s *Server) handleUpdatePeriod(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant or supervisor role required")
		return
	}
	id := r.PathValue("id")
	var status string
	if err := s.db.QueryRow(`SELECT status FROM periods WHERE id = ?`, id).Scan(&status); err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "period not found")
		return
	}
	if status == model.PeriodStatusClosed {
		writeError(w, http.StatusConflict, "PERIOD_LOCKED", "closed period cannot be edited directly; reopen first")
		return
	}
	var req struct {
		OpeningBalanceCents   *int64  `json:"opening_balance_cents"`
		StatementClosingCents *int64  `json:"statement_closing_cents"`
		BookClosingCents      *int64  `json:"book_closing_cents"`
		BookInTransitCents    *int64  `json:"book_in_transit_cents"`
		VarianceNote          *string `json:"variance_note"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	sets := []string{"version = version + 1", "updated_at = ?"}
	args := []any{time.Now().UTC().Format(time.RFC3339)}
	if req.OpeningBalanceCents != nil {
		sets = append(sets, "opening_balance_cents = ?")
		args = append(args, *req.OpeningBalanceCents)
	}
	if req.StatementClosingCents != nil {
		sets = append(sets, "statement_closing_cents = ?")
		args = append(args, *req.StatementClosingCents)
	}
	if req.BookClosingCents != nil {
		sets = append(sets, "book_closing_cents = ?")
		args = append(args, *req.BookClosingCents)
	}
	if req.BookInTransitCents != nil {
		sets = append(sets, "book_in_transit_cents = ?")
		args = append(args, *req.BookInTransitCents)
	}
	if req.VarianceNote != nil {
		sets = append(sets, "variance_note = ?")
		args = append(args, strings.TrimSpace(*req.VarianceNote))
	}
	args = append(args, id)
	if _, err := s.db.Exec("UPDATE periods SET "+strings.Join(sets, ", ")+" WHERE id = ?", args...); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	v, _ := s.computePeriodVariance(id)
	writeJSON(w, http.StatusOK, v)
}

func (s *Server) handleClosePeriod(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanClose() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "finance supervisor role required to close and lock period")
		return
	}
	id := r.PathValue("id")
	var req struct {
		VarianceNote string `json:"variance_note"`
	}
	_ = decodeJSON(r, &req)

	v, err := s.computePeriodVariance(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "period not found")
		return
	}
	if v.Period.Status == model.PeriodStatusClosed {
		writeError(w, http.StatusConflict, "ALREADY_CLOSED", "period is already closed")
		return
	}
	// Strict financial close blockers: opening diff != 0 (even 1 cent!), statement diff != 0, or variance != 0
	if v.OpeningDiffCents != 0 {
		writeError(w, http.StatusUnprocessableEntity, "OPENING_BALANCE_MISMATCH",
			fmt.Sprintf("opening balance differs from expected previous closing by %d minor units; close blocked", v.OpeningDiffCents), v)
		return
	}
	if v.StatementDiffCents != 0 {
		writeError(w, http.StatusUnprocessableEntity, "STATEMENT_BALANCE_MISMATCH",
			fmt.Sprintf("statement closing differs from opening + net inflow by %d minor units; close blocked", v.StatementDiffCents), v)
		return
	}
	if v.VarianceCents != 0 {
		writeError(w, http.StatusUnprocessableEntity, "PERIOD_UNBALANCED",
			fmt.Sprintf("balance reconciliation variance is %d minor units (must be 0 to close)", v.VarianceCents), v)
		return
	}

	snapJSON, _ := json.Marshal(v.UnmatchedLines)
	now := time.Now().UTC().Format(time.RFC3339)
	note := strings.TrimSpace(req.VarianceNote)
	if note == "" {
		note = v.Period.VarianceNote
	}

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec(
		`UPDATE periods
		 SET status = 'closed', expected_opening_cents = ?, bank_in_transit_cents = ?, variance_cents = 0,
		     variance_note = ?, unmatched_snapshot_json = ?, closed_by = ?, closed_by_name = ?, closed_at = ?,
		     reviewed_by = ?, reviewed_by_name = ?, reviewed_at = ?, version = version + 1, updated_at = ?
		 WHERE id = ? AND status != 'closed'`,
		v.ExpectedOpeningCents, v.BankInTransitCents, note, string(snapJSON),
		user.ID, user.Nickname, now, user.ID, user.Nickname, now, now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "ALREADY_CLOSED", "period was concurrently closed")
		return
	}

	// Lock all reconciled lines in this period
	_, _ = tx.Exec(
		`UPDATE bank_lines SET status = 'locked', version = version + 1, updated_at = ?
		 WHERE account_id = ? AND period_key = ? AND status = 'reconciled'`,
		now, v.Period.AccountID, v.Period.PeriodKey,
	)

	s.logAudit(tx, user, "period.close", "period", id,
		`{"status":"open"}`,
		fmt.Sprintf(`{"status":"closed","statement_closing":%d,"book_closing":%d,"unmatched_count":%d}`, v.Period.StatementClosingCents, v.Period.BookClosingCents, len(v.UnmatchedLines)),
		note,
	)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}

	updated, _ := s.computePeriodVariance(id)
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleReopenPeriod(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanClose() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "finance supervisor role required to reopen period")
		return
	}
	id := r.PathValue("id")
	var req struct {
		Reason string `json:"reason"`
		Mode   string `json:"mode"` // reopen | next_period_reversal
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	req.Reason = strings.TrimSpace(req.Reason)
	if req.Reason == "" {
		writeError(w, http.StatusUnprocessableEntity, "REASON_REQUIRED", "reopen reason is mandatory")
		return
	}
	if req.Mode == "" {
		req.Mode = "reopen"
	}

	var accID, periodKey, status string
	if err := s.db.QueryRow(`SELECT account_id, period_key, status FROM periods WHERE id = ?`, id).Scan(&accID, &periodKey, &status); err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "period not found")
		return
	}
	if status != model.PeriodStatusClosed {
		writeError(w, http.StatusConflict, "NOT_CLOSED", "period is not closed")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	if req.Mode == "next_period_reversal" {
		// Keep closed period locked; log reversal note for next period
		_, _ = tx.Exec(
			`UPDATE periods SET reopen_reason = ?, reopened_by = ?, reopened_at = ?, updated_at = ? WHERE id = ?`,
			"[次月冲正] "+req.Reason, user.ID, now, now, id,
		)
		s.logAudit(tx, user, "period.next_month_reversal", "period", id, `{"status":"closed"}`, `{"status":"closed","mode":"next_period_reversal"}`, req.Reason)
	} else {
		_, _ = tx.Exec(
			`UPDATE periods SET status = 'open', reopen_reason = ?, reopened_by = ?, reopened_at = ?, version = version + 1, updated_at = ? WHERE id = ?`,
			req.Reason, user.ID, now, now, id,
		)
		_, _ = tx.Exec(
			`UPDATE bank_lines SET status = 'reconciled', version = version + 1, updated_at = ?
			 WHERE account_id = ? AND period_key = ? AND status = 'locked'`,
			now, accID, periodKey,
		)
		s.logAudit(tx, user, "period.reopen", "period", id, `{"status":"closed"}`, `{"status":"open"}`, req.Reason)
	}

	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	updated, _ := s.computePeriodVariance(id)
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleExportLines(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	format := strings.ToLower(strings.TrimSpace(q.Get("format")))
	if format == "" {
		format = "csv"
	}
	where := []string{"1=1"}
	args := []any{}
	if v := strings.TrimSpace(q.Get("account_id")); v != "" && v != "all" {
		where = append(where, "bl.account_id = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("period_key")); v != "" && v != "all" {
		where = append(where, "bl.period_key = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("status")); v != "" && v != "all" {
		where = append(where, "bl.status = ?")
		args = append(args, v)
	}
	if !user.CanReconcile() && !user.CanImport() {
		where = append(where, "bl.assignee_id = ?")
		args = append(args, user.ID)
	}

	lines, err := s.queryBankLines(strings.Join(where, " AND "), args, 10000)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	scopeNote := fmt.Sprintf("Exported %s UTC | Rows: %d | Account: %s | Period: %s",
		time.Now().UTC().Format(time.RFC3339), len(lines), q.Get("account_id"), q.Get("period_key"))

	if format == "xlsx" {
		data, err := exporter.ExportLinesXLSX(lines, scopeNote)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "EXPORT_ERROR", err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
		w.Header().Set("Content-Disposition", `attachment; filename="reconcile_lines.xlsx"`)
		_, _ = w.Write(data)
		return
	}
	data, err := exporter.ExportLinesCSV(lines, scopeNote)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_ERROR", err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="reconcile_lines.csv"`)
	_, _ = w.Write(data)
}

func (s *Server) handleExportPeriod(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	format := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("format")))
	if format == "" {
		format = "csv"
	}
	v, err := s.computePeriodVariance(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "period not found")
		return
	}
	// Restore account_no briefly for MaskAccountNo (already masked in v.Account.AccountNoMasked)
	acc := v.Account
	acc.AccountNo = acc.AccountNoMasked
	rep := exporter.PeriodReportData{
		Period:               v.Period,
		Account:              acc,
		OpeningDiffCents:     v.OpeningDiffCents,
		PeriodNetInflowCents: v.PeriodNetInflowCents,
		ComputedClosingCents: v.ComputedClosingCents,
		StatementDiffCents:   v.StatementDiffCents,
		AdjustedBankCents:    v.AdjustedBankCents,
		AdjustedBookCents:    v.AdjustedBookCents,
		UnmatchedLines:       v.UnmatchedLines,
	}
	if format == "xlsx" {
		data, err := exporter.ExportPeriodXLSX(rep)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "EXPORT_ERROR", err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="reconcile_period_%s.xlsx"`, v.Period.PeriodKey))
		_, _ = w.Write(data)
		return
	}
	data, err := exporter.ExportPeriodCSV(rep)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_ERROR", err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="reconcile_period_%s.csv"`, v.Period.PeriodKey))
	_, _ = w.Write(data)
}

var _ = sql.ErrNoRows
