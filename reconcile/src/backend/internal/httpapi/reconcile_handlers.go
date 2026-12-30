package httpapi

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/reconcile/internal/auth"
	"github.com/dootask/reconcile/internal/importer"
	"github.com/dootask/reconcile/internal/matcher"
	"github.com/dootask/reconcile/internal/model"
	"github.com/google/uuid"
)

func (s *Server) handleImportSample(w http.ResponseWriter, r *http.Request) {
	kind := strings.TrimSpace(r.URL.Query().Get("type"))
	var content string
	var filename string
	switch kind {
	case "open_items":
		filename = "sample_open_items.csv"
		content = "\xEF\xBB\xBF单据编号,订单号,类型,往来单位,单据日期,到期日,金额,币种,备注\n" +
			"AR-202612-901,ORD-202612-9001,receivable,明远实业有限公司,2026-12-20,2027-01-05,600.00,CNY,第一批货款\n" +
			"AR-202612-902,ORD-202612-9001,receivable,明远实业有限公司,2026-12-20,2027-01-05,400.00,CNY,第二批货款\n" +
			"RF-202612-901,ORD-202612-9001,refund,明远实业有限公司,2026-12-22,2026-12-30,100.00,CNY,业务退款\n"
	case "payment":
		filename = "sample_payment_statement.csv"
		content = "\xEF\xBB\xBF导出汇总行 - 商户结算单\n" +
			"入账日期,商户订单/流水号,买家/对方名称,商品/备注,实收净额,收支方向\n" +
			"2026-12-21,PAY20261221001,明远实业有限公司,订单ORD-202612-9001渠道实收(已扣手续费3.00),997.00,收入\n" +
			"2026-12-22,PAY20261222002,明远实业有限公司,ORD-202612-9001原路退款,100.00,支出\n"
	default:
		filename = "sample_bank_statement.csv"
		content = "\xEF\xBB\xBF交易日期,流水号,对方户名,摘要,支出金额,收入金额\n" +
			"2026-12-20,BK20261220001,明远实业有限公司,货款 ORD-202612-9001,,997.00\n" +
			"2026-12-21,BK20261221002,顺丰速运有限公司,月结快递费,350.00,\n"
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
	_, _ = w.Write([]byte(content))
}

func (s *Server) handleListImportRuns(w http.ResponseWriter, r *http.Request) {
	accountID := strings.TrimSpace(r.URL.Query().Get("account_id"))
	q := `SELECT r.id, r.account_id, COALESCE(a.name,''), r.source_type, r.file_name, r.file_hash, r.period_key,
		r.encoding, r.opening_balance_cents, r.closing_balance_cents, r.net_inflow_cents, r.balance_check_ok,
		r.balance_diff_cents, r.total_rows, r.inserted_rows, r.skipped_rows, r.error_rows, r.suspected_dup_rows,
		r.status, r.created_by, r.created_by_name, r.created_at
		FROM statement_runs r LEFT JOIN accounts a ON a.id = r.account_id`
	args := []any{}
	if accountID != "" {
		q += ` WHERE r.account_id = ?`
		args = append(args, accountID)
	}
	q += ` ORDER BY r.created_at DESC LIMIT 50`

	rows, err := s.db.Query(q, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer rows.Close()
	runs := []model.StatementRun{}
	for rows.Next() {
		var run model.StatementRun
		var okInt int
		if rows.Scan(
			&run.ID, &run.AccountID, &run.AccountName, &run.SourceType, &run.FileName, &run.FileHash, &run.PeriodKey,
			&run.Encoding, &run.OpeningBalanceCents, &run.ClosingBalanceCents, &run.NetInflowCents, &okInt,
			&run.BalanceDiffCents, &run.TotalRows, &run.InsertedRows, &run.SkippedRows, &run.ErrorRows, &run.SuspectedDupRows,
			&run.Status, &run.CreatedBy, &run.CreatedByName, &run.CreatedAt,
		) == nil {
			run.BalanceCheckOK = okInt == 1
			runs = append(runs, run)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"runs": runs})
}

func parseImportRequest(r *http.Request) ([]byte, importer.ImportOptions, error) {
	ct := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.Contains(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(importer.MaxImportBytes + 1024*1024); err != nil {
			return nil, importer.ImportOptions{}, err
		}
		file, header, err := r.FormFile("file")
		if err != nil {
			return nil, importer.ImportOptions{}, fmt.Errorf("missing file upload: %w", err)
		}
		defer file.Close()
		raw, err := io.ReadAll(io.LimitReader(file, importer.MaxImportBytes+1))
		if err != nil {
			return nil, importer.ImportOptions{}, err
		}
		var opts importer.ImportOptions
		if optStr := r.FormValue("options"); optStr != "" {
			_ = json.Unmarshal([]byte(optStr), &opts)
		}
		if opts.AccountID == "" {
			opts.AccountID = r.FormValue("account_id")
		}
		if opts.SourceType == "" {
			opts.SourceType = r.FormValue("source_type")
		}
		if opts.FileName == "" && header != nil {
			opts.FileName = header.Filename
		}
		if opts.PeriodKey == "" {
			opts.PeriodKey = r.FormValue("period_key")
		}
		if skipStr := r.FormValue("skip_rows"); skipStr != "" {
			if n, err := strconv.Atoi(skipStr); err == nil {
				opts.SkipRows = n
			}
		}
		return raw, opts, nil
	}

	var body struct {
		importer.ImportOptions
		Content       string `json:"content"`
		ContentBase64 string `json:"content_base64"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, importer.MaxImportBytes*2)).Decode(&body); err != nil {
		return nil, importer.ImportOptions{}, err
	}
	var raw []byte
	if body.ContentBase64 != "" {
		dec, err := base64.StdEncoding.DecodeString(body.ContentBase64)
		if err != nil {
			return nil, importer.ImportOptions{}, fmt.Errorf("invalid base64: %w", err)
		}
		raw = dec
	} else {
		raw = []byte(body.Content)
	}
	return raw, body.ImportOptions, nil
}

func (s *Server) handleImportPreview(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanImport() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "cashier/accountant role required to import statements")
		return
	}
	raw, opts, err := parseImportRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", err.Error())
		return
	}
	preview, err := importer.Preview(s.db, raw, opts)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "IMPORT_PREVIEW_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

func (s *Server) handleImportCommit(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanImport() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "cashier/accountant role required to import statements")
		return
	}
	raw, opts, err := parseImportRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", err.Error())
		return
	}
	res, err := importer.Commit(s.db, raw, opts, user)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "IMPORT_COMMIT_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func computeAgingDays(txDate string) int {
	t, err := time.Parse("2006-01-02", strings.TrimSpace(txDate))
	if err != nil {
		return 0
	}
	days := int(time.Since(t).Hours() / 24)
	if days < 0 {
		return 0
	}
	return days
}

func (s *Server) queryBankLines(whereClause string, args []any, limit int) ([]model.BankLine, error) {
	q := `SELECT bl.id, bl.account_id, COALESCE(a.name,''), COALESCE(a.account_no,''), bl.statement_run_id, bl.period_key,
		bl.tx_date, bl.value_date, bl.bank_tx_no, bl.direction, bl.amount_cents, bl.currency,
		bl.counterparty, bl.counterparty_clean, bl.memo, bl.memo_clean, bl.business_ref,
		bl.status, bl.allocated_cents, bl.adjusted_cents, bl.remaining_cents,
		bl.suspected_duplicate, bl.suspected_dup_of, bl.is_internal_transfer, bl.transfer_pair_line_id,
		bl.assignee_id, bl.assignee_name, bl.assignee_avatar, bl.claim_note, bl.claimed_at, bl.claim_due_date,
		bl.task_id, bl.department_id, bl.carry_over_from_period, bl.version, bl.created_at, bl.updated_at
		FROM bank_lines bl LEFT JOIN accounts a ON a.id = bl.account_id`
	if whereClause != "" {
		q += " WHERE " + whereClause
	}
	q += " ORDER BY bl.tx_date DESC, bl.created_at DESC"
	if limit > 0 {
		q += fmt.Sprintf(" LIMIT %d", limit)
	}
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []model.BankLine{}
	for rows.Next() {
		var l model.BankLine
		var rawAccNo string
		var susDup, isTx int
		if err := rows.Scan(
			&l.ID, &l.AccountID, &l.AccountName, &rawAccNo, &l.StatementRunID, &l.PeriodKey,
			&l.TxDate, &l.ValueDate, &l.BankTxNo, &l.Direction, &l.AmountCents, &l.Currency,
			&l.Counterparty, &l.CounterpartyClean, &l.Memo, &l.MemoClean, &l.BusinessRef,
			&l.Status, &l.AllocatedCents, &l.AdjustedCents, &l.RemainingCents,
			&susDup, &l.SuspectedDupOf, &isTx, &l.TransferPairLineID,
			&l.AssigneeID, &l.AssigneeName, &l.AssigneeAvatar, &l.ClaimNote, &l.ClaimedAt, &l.ClaimDueDate,
			&l.TaskID, &l.DepartmentID, &l.CarryOverFromPeriod, &l.Version, &l.CreatedAt, &l.UpdatedAt,
		); err == nil {
			l.AccountNoMasked = model.MaskAccountNo(rawAccNo)
			l.SuspectedDuplicate = susDup == 1
			l.IsInternalTransfer = isTx == 1
			l.AgingDays = computeAgingDays(l.TxDate)
			list = append(list, l)
		}
	}
	return list, nil
}

func (s *Server) handleListBankLines(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	q := r.URL.Query()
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
		if v == "unmatched" {
			where = append(where, "bl.remaining_cents > 0 AND bl.status NOT IN ('reconciled','locked')")
		} else {
			where = append(where, "bl.status = ?")
			args = append(args, v)
		}
	}
	if v := strings.TrimSpace(q.Get("direction")); v != "" && v != "all" {
		where = append(where, "bl.direction = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("search")); v != "" {
		like := "%" + v + "%"
		where = append(where, "(bl.counterparty LIKE ? OR bl.counterparty_clean LIKE ? OR bl.memo LIKE ? OR bl.bank_tx_no LIKE ? OR bl.business_ref LIKE ?)")
		args = append(args, like, like, like, like, like)
	}
	if q.Get("mine") == "true" || (!user.CanReconcile() && !user.CanImport()) {
		where = append(where, "bl.assignee_id = ?")
		args = append(args, user.ID)
	}

	limit := 200
	if l, err := strconv.Atoi(q.Get("limit")); err == nil && l > 0 && l <= 1000 {
		limit = l
	}

	lines, err := s.queryBankLines(strings.Join(where, " AND "), args, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"lines": lines, "total": len(lines)})
}

func (s *Server) handleGetBankLine(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	lines, err := s.queryBankLines("bl.id = ?", []any{id}, 1)
	if err != nil || len(lines) == 0 {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "bank line not found")
		return
	}
	allocs := s.queryAllocations("a.bank_line_id = ?", []any{id})
	adjs := s.queryAdjustments("bank_line_id = ?", []any{id})
	writeJSON(w, http.StatusOK, map[string]any{
		"line":        lines[0],
		"allocations": allocs,
		"adjustments": adjs,
	})
}

func (s *Server) handleAssignBankLine(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() && !user.CanImport() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "finance role required to assign claim")
		return
	}
	id := r.PathValue("id")
	var req struct {
		AssigneeID     int64  `json:"assignee_id"`
		AssigneeName   string `json:"assignee_name"`
		AssigneeAvatar string `json:"assignee_avatar"`
		ClaimDueDate   string `json:"claim_due_date"`
		Note           string `json:"note"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	if req.AssigneeID <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "assignee_id is required")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.Exec(
		`UPDATE bank_lines SET assignee_id=?, assignee_name=?, assignee_avatar=?, claim_due_date=?, claim_note=CASE WHEN ?!='' THEN ? ELSE claim_note END,
		 status=CASE WHEN status IN ('pending','suggested') THEN 'claiming' ELSE status END, version=version+1, updated_at=?
		 WHERE id=? AND status != 'locked'`,
		req.AssigneeID, strings.TrimSpace(req.AssigneeName), auth.NormalizeAvatar(req.AssigneeAvatar),
		strings.TrimSpace(req.ClaimDueDate), strings.TrimSpace(req.Note), strings.TrimSpace(req.Note), now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "LOCKED_OR_NOT_FOUND", "line not found or belongs to a locked period")
		return
	}
	s.logAudit(nil, user, "line.assign", "bank_line", id, "", fmt.Sprintf(`{"assignee_id":%d,"assignee_name":%q}`, req.AssigneeID, req.AssigneeName), "Assigned for claim")
	lines, _ := s.queryBankLines("bl.id = ?", []any{id}, 1)
	writeJSON(w, http.StatusOK, map[string]any{"line": lines[0]})
}

func (s *Server) handleClaimBankLine(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	var req struct {
		BusinessRef string `json:"business_ref"`
		ClaimNote   string `json:"claim_note"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	var assigneeID int64
	var status string
	if err := s.db.QueryRow(`SELECT assignee_id, status FROM bank_lines WHERE id = ?`, id).Scan(&assigneeID, &status); err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "bank line not found")
		return
	}
	if status == model.LineStatusLocked {
		writeError(w, http.StatusConflict, "LOCKED", "bank line is locked")
		return
	}
	// Sales users can only claim lines assigned to them or unassigned claiming lines
	if !user.CanReconcile() && assigneeID != 0 && assigneeID != user.ID {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "you can only claim lines assigned to you")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := s.db.Exec(
		`UPDATE bank_lines SET assignee_id=CASE WHEN assignee_id=0 THEN ? ELSE assignee_id END,
		 assignee_name=CASE WHEN assignee_name='' THEN ? ELSE assignee_name END,
		 business_ref=CASE WHEN ?!='' THEN ? ELSE business_ref END,
		 claim_note=?, claimed_at=?, status=CASE WHEN status='claiming' THEN 'pending' ELSE status END, version=version+1, updated_at=?
		 WHERE id = ?`,
		user.ID, user.Nickname, strings.TrimSpace(req.BusinessRef), strings.TrimSpace(req.BusinessRef),
		strings.TrimSpace(req.ClaimNote), now, now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	s.logAudit(nil, user, "line.claim", "bank_line", id, "", fmt.Sprintf(`{"business_ref":%q,"claim_note":%q}`, req.BusinessRef, req.ClaimNote), "Submitted claim info")
	lines, _ := s.queryBankLines("bl.id = ?", []any{id}, 1)
	writeJSON(w, http.StatusOK, map[string]any{"line": lines[0]})
}

func (s *Server) handleCarryOverBankLine(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant/supervisor role required")
		return
	}
	id := r.PathValue("id")
	var req struct {
		TargetPeriodKey string `json:"target_period_key"`
		Reason          string `json:"reason"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	req.TargetPeriodKey = strings.TrimSpace(req.TargetPeriodKey)
	if len(req.TargetPeriodKey) != 7 {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "target_period_key must be YYYY-MM")
		return
	}
	var oldPeriod, status string
	var rem int64
	if err := s.db.QueryRow(`SELECT period_key, status, remaining_cents FROM bank_lines WHERE id = ?`, id).Scan(&oldPeriod, &status, &rem); err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "bank line not found")
		return
	}
	if status == model.LineStatusLocked || rem <= 0 {
		writeError(w, http.StatusConflict, "INVALID_STATE", "only open/partial lines can be carried over")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := s.db.Exec(
		`UPDATE bank_lines SET carry_over_from_period = CASE WHEN carry_over_from_period='' THEN period_key ELSE carry_over_from_period END,
		 period_key = ?, version = version + 1, updated_at = ? WHERE id = ?`,
		req.TargetPeriodKey, now, id,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	s.logAudit(nil, user, "line.carry_over", "bank_line", id, fmt.Sprintf(`{"period_key":%q}`, oldPeriod), fmt.Sprintf(`{"period_key":%q}`, req.TargetPeriodKey), req.Reason)
	lines, _ := s.queryBankLines("bl.id = ?", []any{id}, 1)
	writeJSON(w, http.StatusOK, map[string]any{"line": lines[0]})
}

func (s *Server) handleLinkBankLineTask(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	var req struct {
		TaskID int64 `json:"task_id"`
	}
	if err := decodeJSON(r, &req); err != nil || req.TaskID <= 0 {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "valid positive task_id is required")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.Exec(`UPDATE bank_lines SET task_id = ?, updated_at = ? WHERE id = ?`, req.TaskID, now, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "bank line not found")
		return
	}
	s.logAudit(nil, user, "line.link_task", "bank_line", id, "", fmt.Sprintf(`{"task_id":%d}`, req.TaskID), "Linked follow-up task")
	writeJSON(w, http.StatusOK, map[string]any{"task_id": req.TaskID})
}

// Open items
func (s *Server) queryOpenItems(whereClause string, args []any, limit int) ([]model.OpenItem, error) {
	q := `SELECT id, entity_name, item_type, doc_no, order_no, source_system, external_ref,
		counterparty, counterparty_clean, tx_date, due_date, direction, amount_cents, currency,
		allocated_cents, remaining_cents, status, memo, owner_id, owner_name, department_id, version, created_at, updated_at
		FROM open_items`
	if whereClause != "" {
		q += " WHERE " + whereClause
	}
	q += " ORDER BY tx_date DESC, doc_no ASC"
	if limit > 0 {
		q += fmt.Sprintf(" LIMIT %d", limit)
	}
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.OpenItem{}
	for rows.Next() {
		var oi model.OpenItem
		if rows.Scan(
			&oi.ID, &oi.EntityName, &oi.ItemType, &oi.DocNo, &oi.OrderNo, &oi.SourceSystem, &oi.ExternalRef,
			&oi.Counterparty, &oi.CounterpartyClean, &oi.TxDate, &oi.DueDate, &oi.Direction, &oi.AmountCents, &oi.Currency,
			&oi.AllocatedCents, &oi.RemainingCents, &oi.Status, &oi.Memo, &oi.OwnerID, &oi.OwnerName, &oi.DepartmentID,
			&oi.Version, &oi.CreatedAt, &oi.UpdatedAt,
		) == nil {
			out = append(out, oi)
		}
	}
	return out, nil
}

func (s *Server) handleListOpenItems(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	where := []string{"1=1"}
	args := []any{}
	if v := strings.TrimSpace(q.Get("status")); v != "" && v != "all" {
		if v == "unsettled" {
			where = append(where, "status IN ('open','partial') AND remaining_cents > 0")
		} else {
			where = append(where, "status = ?")
			args = append(args, v)
		}
	}
	if v := strings.TrimSpace(q.Get("currency")); v != "" && v != "all" {
		where = append(where, "currency = ?")
		args = append(args, strings.ToUpper(v))
	}
	if v := strings.TrimSpace(q.Get("direction")); v != "" && v != "all" {
		where = append(where, "direction = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("search")); v != "" {
		like := "%" + v + "%"
		where = append(where, "(doc_no LIKE ? OR order_no LIKE ? OR counterparty LIKE ? OR memo LIKE ?)")
		args = append(args, like, like, like, like)
	}
	items, err := s.queryOpenItems(strings.Join(where, " AND "), args, 300)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "total": len(items)})
}

func (s *Server) handleCreateOpenItem(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanImport() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "finance role required")
		return
	}
	var req struct {
		EntityName   string `json:"entity_name"`
		ItemType     string `json:"item_type"`
		DocNo        string `json:"doc_no"`
		OrderNo      string `json:"order_no"`
		Counterparty string `json:"counterparty"`
		TxDate       string `json:"tx_date"`
		DueDate      string `json:"due_date"`
		Direction    string `json:"direction"`
		AmountCents  int64  `json:"amount_cents"`
		Currency     string `json:"currency"`
		Memo         string `json:"memo"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	req.DocNo = strings.TrimSpace(req.DocNo)
	if req.DocNo == "" || req.AmountCents <= 0 {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "doc_no and positive amount_cents are required")
		return
	}
	if req.ItemType == "" {
		req.ItemType = "receivable"
	}
	if req.Direction == "" {
		if req.ItemType == "payable" || req.ItemType == "refund" || req.ItemType == "expense" {
			req.Direction = model.DirectionOut
		} else {
			req.Direction = model.DirectionIn
		}
	}
	if req.Currency == "" {
		req.Currency = "CNY"
	}
	if req.TxDate == "" {
		req.TxDate = time.Now().Format("2006-01-02")
	}
	now := time.Now().UTC().Format(time.RFC3339)
	oi := model.OpenItem{
		ID:                "oi-" + uuid.NewString()[:12],
		EntityName:        strings.TrimSpace(req.EntityName),
		ItemType:          req.ItemType,
		DocNo:             req.DocNo,
		OrderNo:           strings.TrimSpace(req.OrderNo),
		SourceSystem:      "manual",
		ExternalRef:       strings.TrimSpace(req.OrderNo),
		Counterparty:      strings.TrimSpace(req.Counterparty),
		CounterpartyClean: importer.CleanText(req.Counterparty, nil),
		TxDate:            req.TxDate,
		DueDate:           req.DueDate,
		Direction:         req.Direction,
		AmountCents:       req.AmountCents,
		Currency:          strings.ToUpper(req.Currency),
		AllocatedCents:    0,
		RemainingCents:    req.AmountCents,
		Status:            model.ItemStatusOpen,
		Memo:              strings.TrimSpace(req.Memo),
		OwnerID:           user.ID,
		OwnerName:         user.Nickname,
		Version:           1,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	_, err := s.db.Exec(
		`INSERT INTO open_items (id, entity_name, item_type, doc_no, order_no, source_system, external_ref, counterparty, counterparty_clean, tx_date, due_date, direction, amount_cents, currency, allocated_cents, remaining_cents, status, memo, owner_id, owner_name, department_id, version, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'open', ?, ?, ?, 0, 1, ?, ?)`,
		oi.ID, oi.EntityName, oi.ItemType, oi.DocNo, oi.OrderNo, oi.ExternalRef, oi.Counterparty, oi.CounterpartyClean,
		oi.TxDate, oi.DueDate, oi.Direction, oi.AmountCents, oi.Currency, oi.RemainingCents, oi.Memo, oi.OwnerID, oi.OwnerName, now, now,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			writeError(w, http.StatusConflict, "DUPLICATE_DOC_NO", "open item with this doc_no already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	s.logAudit(nil, user, "open_item.create", "open_item", oi.ID, "", fmt.Sprintf(`{"doc_no":%q,"amount_cents":%d}`, oi.DocNo, oi.AmountCents), "Created open item")
	writeJSON(w, http.StatusCreated, map[string]any{"item": oi})
}

func (s *Server) handleVoidOpenItem(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant/supervisor role required")
		return
	}
	id := r.PathValue("id")
	res, err := s.db.Exec(`UPDATE open_items SET status='void', version=version+1, updated_at=? WHERE id=? AND allocated_cents = 0`, time.Now().UTC().Format(time.RFC3339), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		writeError(w, http.StatusConflict, "CANNOT_VOID", "item not found or already partially/fully allocated")
		return
	}
	s.logAudit(nil, user, "open_item.void", "open_item", id, "", `{"status":"void"}`, "Voided open item")
	writeJSON(w, http.StatusOK, map[string]any{"voided": true})
}

// OpenAPI operation: listUnmatched
func (s *Server) handleListUnmatched(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	where := []string{"bl.remaining_cents > 0", "bl.status NOT IN ('reconciled','locked')"}
	args := []any{}
	if v := strings.TrimSpace(q.Get("account_id")); v != "" && v != "all" {
		where = append(where, "bl.account_id = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(q.Get("period_key")); v != "" && v != "all" {
		where = append(where, "bl.period_key = ?")
		args = append(args, v)
	}
	if !user.CanReconcile() && !user.CanImport() {
		where = append(where, "bl.assignee_id = ?")
		args = append(args, user.ID)
	}
	lines, err := s.queryBankLines(strings.Join(where, " AND "), args, 200)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	items, _ := s.queryOpenItems("status IN ('open','partial') AND remaining_cents > 0", nil, 200)
	writeJSON(w, http.StatusOK, map[string]any{
		"unmatched_bank_lines": lines,
		"open_items":           items,
		"unmatched_count":      len(lines),
		"open_item_count":      len(items),
	})
}

func (s *Server) accountNameMap() map[string]string {
	m := make(map[string]string)
	rows, err := s.db.Query(`SELECT id, name FROM accounts`)
	if err != nil {
		return m
	}
	defer rows.Close()
	for rows.Next() {
		var id, name string
		if rows.Scan(&id, &name) == nil {
			m[id] = name
		}
	}
	return m
}

// OpenAPI operation: suggestMatches
func (s *Server) handleSuggestMatches(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lineID := strings.TrimSpace(q.Get("bank_line_id"))
	accountID := strings.TrimSpace(q.Get("account_id"))
	periodKey := strings.TrimSpace(q.Get("period_key"))
	windowDays, _ := strconv.Atoi(q.Get("date_window_days"))

	where := []string{"bl.remaining_cents > 0", "bl.status NOT IN ('reconciled','locked')"}
	args := []any{}
	if lineID != "" {
		where = append(where, "bl.id = ?")
		args = append(args, lineID)
	}
	if accountID != "" && accountID != "all" {
		where = append(where, "bl.account_id = ?")
		args = append(args, accountID)
	}
	if periodKey != "" && periodKey != "all" {
		where = append(where, "bl.period_key = ?")
		args = append(args, periodKey)
	}
	lines, err := s.queryBankLines(strings.Join(where, " AND "), args, 100)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	allUnmatched, _ := s.queryBankLines("bl.remaining_cents > 0 AND bl.status NOT IN ('reconciled','locked')", nil, 300)
	openItems, _ := s.queryOpenItems("status IN ('open','partial') AND remaining_cents > 0", nil, 500)
	rules := s.loadRules()
	accNames := s.accountNameMap()

	suggestions := make([]matcher.LineSuggestion, 0, len(lines))
	autoCount := 0
	for i := range lines {
		sug := matcher.SuggestForLine(&lines[i], openItems, rules, allUnmatched, accNames, matcher.SuggestOptions{
			DateWindowDays: windowDays,
			MaxResults:     6,
		})
		if sug.AutoConfirmable {
			autoCount++
		}
		suggestions = append(suggestions, sug)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"suggestions":          suggestions,
		"auto_confirmable_cnt": autoCount,
	})
}

// OpenAPI operation: previewAllocation
func (s *Server) handlePreviewAllocation(w http.ResponseWriter, r *http.Request) {
	var req matcher.AllocationPreviewRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	if req.BankLineID == "" {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "bank_line_id is required")
		return
	}
	res, err := matcher.PreviewAllocation(s.db, req)
	if err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) queryAllocations(whereClause string, args []any) []model.Allocation {
	q := `SELECT a.id, a.bank_line_id, a.open_item_id, COALESCE(oi.doc_no,''), a.transfer_bank_line_id,
		a.allocation_type, a.signed_amount_cents, a.currency, a.fx_rate_num, a.fx_rate_den, a.fx_diff_cents,
		a.parent_allocation_id, a.is_reversed, a.period_key, a.note, a.created_by, a.created_by_name, a.created_at
		FROM allocations a LEFT JOIN open_items oi ON oi.id = a.open_item_id`
	if whereClause != "" {
		q += " WHERE " + whereClause
	}
	q += " ORDER BY a.created_at DESC LIMIT 200"
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return []model.Allocation{}
	}
	defer rows.Close()
	out := []model.Allocation{}
	for rows.Next() {
		var al model.Allocation
		var isRev int
		if rows.Scan(
			&al.ID, &al.BankLineID, &al.OpenItemID, &al.OpenItemDocNo, &al.TransferBankLineID,
			&al.AllocationType, &al.SignedAmountCents, &al.Currency, &al.FXRateNum, &al.FXRateDen, &al.FXDiffCents,
			&al.ParentAllocationID, &isRev, &al.PeriodKey, &al.Note, &al.CreatedBy, &al.CreatedByName, &al.CreatedAt,
		) == nil {
			al.IsReversed = isRev == 1
			out = append(out, al)
		}
	}
	return out
}

func (s *Server) queryAdjustments(whereClause string, args []any) []model.Adjustment {
	q := `SELECT id, bank_line_id, category, signed_amount_cents, currency, reason, status, parent_adjustment_id, period_key, created_by, created_by_name, created_at
		FROM adjustments`
	if whereClause != "" {
		q += " WHERE " + whereClause
	}
	q += " ORDER BY created_at DESC LIMIT 200"
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return []model.Adjustment{}
	}
	defer rows.Close()
	out := []model.Adjustment{}
	for rows.Next() {
		var adj model.Adjustment
		if rows.Scan(&adj.ID, &adj.BankLineID, &adj.Category, &adj.SignedAmountCents, &adj.Currency, &adj.Reason, &adj.Status, &adj.ParentAdjustmentID, &adj.PeriodKey, &adj.CreatedBy, &adj.CreatedByName, &adj.CreatedAt) == nil {
			out = append(out, adj)
		}
	}
	return out
}

func (s *Server) handleListAllocations(w http.ResponseWriter, r *http.Request) {
	lineID := strings.TrimSpace(r.URL.Query().Get("bank_line_id"))
	periodKey := strings.TrimSpace(r.URL.Query().Get("period_key"))
	where := []string{"1=1"}
	args := []any{}
	if lineID != "" {
		where = append(where, "a.bank_line_id = ?")
		args = append(args, lineID)
	}
	if periodKey != "" {
		where = append(where, "a.period_key = ?")
		args = append(args, periodKey)
	}
	allocs := s.queryAllocations(strings.Join(where, " AND "), args)

	adjWhere := []string{"1=1"}
	adjArgs := []any{}
	if lineID != "" {
		adjWhere = append(adjWhere, "bank_line_id = ?")
		adjArgs = append(adjArgs, lineID)
	}
	if periodKey != "" {
		adjWhere = append(adjWhere, "period_key = ?")
		adjArgs = append(adjArgs, periodKey)
	}
	adjs := s.queryAdjustments(strings.Join(adjWhere, " AND "), adjArgs)
	writeJSON(w, http.StatusOK, map[string]any{"allocations": allocs, "adjustments": adjs})
}

type CommitAllocationRequest struct {
	BankLineID      string                          `json:"bank_line_id"`
	ExpectedVersion int64                           `json:"expected_version,omitempty"`
	Items           []matcher.AllocationPreviewItem `json:"items"`
	Adjustments     []matcher.AdjustmentPreviewItem `json:"adjustments"`
	Note            string                          `json:"note"`
	// Optional N:1 support: multiple bank lines allocated to a single open item
	BankLines []struct {
		BankLineID      string `json:"bank_line_id"`
		AmountCents     int64  `json:"amount_cents"`
		ExpectedVersion int64  `json:"expected_version,omitempty"`
	} `json:"bank_lines,omitempty"`
	OpenItemID string `json:"open_item_id,omitempty"`
}

// commitSingleLineAllocation executes 1:1 / 1:N / partial + adjustments atomically with strict concurrency guards.
func (s *Server) commitSingleLineAllocation(user *model.User, req CommitAllocationRequest) (map[string]any, int, string, string) {
	if req.BankLineID == "" {
		return nil, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "bank_line_id is required"
	}
	if len(req.Items) == 0 && len(req.Adjustments) == 0 {
		return nil, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "at least one item or adjustment is required"
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, http.StatusInternalServerError, "DB_ERROR", err.Error()
	}
	defer func() { _ = tx.Rollback() }()

	// Read current bank line state inside transaction
	var line model.BankLine
	err = tx.QueryRow(
		`SELECT id, account_id, period_key, direction, amount_cents, currency, status, allocated_cents, adjusted_cents, remaining_cents, version
		 FROM bank_lines WHERE id = ?`, req.BankLineID,
	).Scan(&line.ID, &line.AccountID, &line.PeriodKey, &line.Direction, &line.AmountCents, &line.Currency, &line.Status, &line.AllocatedCents, &line.AdjustedCents, &line.RemainingCents, &line.Version)
	if err != nil {
		return nil, http.StatusNotFound, "NOT_FOUND", "bank line not found"
	}
	if line.Status == model.LineStatusLocked {
		return nil, http.StatusConflict, "PERIOD_LOCKED", "bank line is locked in a closed period"
	}
	if req.ExpectedVersion > 0 && line.Version != req.ExpectedVersion {
		return nil, http.StatusConflict, "CONCURRENT_CONFLICT", fmt.Sprintf("bank line was modified concurrently (expected v%d, current v%d)", req.ExpectedVersion, line.Version)
	}

	// Verify period is not closed
	var perStatus string
	if tx.QueryRow(`SELECT status FROM periods WHERE account_id = ? AND period_key = ?`, line.AccountID, line.PeriodKey).Scan(&perStatus) == nil && perStatus == model.PeriodStatusClosed {
		return nil, http.StatusConflict, "PERIOD_LOCKED", "target accounting period is closed"
	}

	now := time.Now().UTC().Format(time.RFC3339)
	var sumAlloc int64
	var sumAdj int64

	createdAllocs := []model.Allocation{}
	createdAdjs := []model.Adjustment{}

	// Process open items with conditional SQL UPDATE to prevent concurrent over-allocation
	for _, it := range req.Items {
		if it.AmountCents <= 0 {
			return nil, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "allocation amount must be positive"
		}
		var oiDir, oiCur, oiStatus string
		var oiAmt, oiAlloc, oiRem int64
		err := tx.QueryRow(
			`SELECT direction, currency, status, amount_cents, allocated_cents, remaining_cents FROM open_items WHERE id = ?`,
			it.OpenItemID,
		).Scan(&oiDir, &oiCur, &oiStatus, &oiAmt, &oiAlloc, &oiRem)
		if err != nil {
			return nil, http.StatusNotFound, "NOT_FOUND", fmt.Sprintf("open item %s not found", it.OpenItemID)
		}
		if oiStatus == model.ItemStatusVoid {
			return nil, http.StatusConflict, "ITEM_VOID", fmt.Sprintf("open item %s is void", it.OpenItemID)
		}
		if oiDir != line.Direction {
			return nil, http.StatusUnprocessableEntity, "DIRECTION_MISMATCH", fmt.Sprintf("open item %s direction does not match bank line", it.OpenItemID)
		}
		// Strict v1 guard: forbid automatic/unrated cross-currency settlement
		if !strings.EqualFold(oiCur, line.Currency) {
			return nil, http.StatusUnprocessableEntity, "CROSS_CURRENCY_FORBIDDEN", fmt.Sprintf("cross-currency settlement (%s vs %s) is disabled in v1", oiCur, line.Currency)
		}

		// Atomic conditional update on open_item (guarantees remaining never goes negative!)
		updRes, err := tx.Exec(
			`UPDATE open_items
			 SET allocated_cents = allocated_cents + ?,
			     remaining_cents = amount_cents - (allocated_cents + ?),
			     status = CASE WHEN amount_cents - (allocated_cents + ?) = 0 THEN 'settled' ELSE 'partial' END,
			     version = version + 1,
			     updated_at = ?
			 WHERE id = ? AND status IN ('open','partial') AND (amount_cents - allocated_cents) >= ?`,
			it.AmountCents, it.AmountCents, it.AmountCents, now, it.OpenItemID, it.AmountCents,
		)
		if err != nil {
			return nil, http.StatusInternalServerError, "DB_ERROR", err.Error()
		}
		aff, _ := updRes.RowsAffected()
		if aff == 0 {
			return nil, http.StatusConflict, "CONCURRENT_CONFLICT", fmt.Sprintf("open item %s insufficient remaining balance or concurrent modification", it.OpenItemID)
		}

		alloc := model.Allocation{
			ID:                "alloc-" + uuid.NewString()[:12],
			BankLineID:        line.ID,
			OpenItemID:        it.OpenItemID,
			AllocationType:    "match",
			SignedAmountCents: it.AmountCents,
			Currency:          line.Currency,
			FXRateNum:         1,
			FXRateDen:         1,
			PeriodKey:         line.PeriodKey,
			Note:              strings.TrimSpace(req.Note),
			CreatedBy:         user.ID,
			CreatedByName:     user.Nickname,
			CreatedAt:         now,
		}
		if _, err := tx.Exec(
			`INSERT INTO allocations (id, bank_line_id, open_item_id, transfer_bank_line_id, allocation_type, signed_amount_cents, currency, fx_rate_num, fx_rate_den, fx_diff_cents, parent_allocation_id, is_reversed, period_key, note, created_by, created_by_name, created_at)
			 VALUES (?, ?, ?, '', 'match', ?, ?, 1, 1, 0, '', 0, ?, ?, ?, ?, ?)`,
			alloc.ID, alloc.BankLineID, alloc.OpenItemID, alloc.SignedAmountCents, alloc.Currency, alloc.PeriodKey, alloc.Note, alloc.CreatedBy, alloc.CreatedByName, alloc.CreatedAt,
		); err != nil {
			return nil, http.StatusInternalServerError, "DB_ERROR", err.Error()
		}
		createdAllocs = append(createdAllocs, alloc)
		sumAlloc += it.AmountCents
	}

	// Process adjustments (e.g., bank_fee = -300 so 99700 = 60000 + 40000 + (-300) + 0)
	for _, adjReq := range req.Adjustments {
		if adjReq.SignedAmountCents == 0 {
			return nil, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "adjustment signed_amount_cents cannot be zero"
		}
		cat := strings.TrimSpace(adjReq.Category)
		if cat == "" {
			cat = "other"
		}
		adj := model.Adjustment{
			ID:                "adj-" + uuid.NewString()[:12],
			BankLineID:        line.ID,
			Category:          cat,
			SignedAmountCents: adjReq.SignedAmountCents,
			Currency:          line.Currency,
			Reason:            strings.TrimSpace(adjReq.Reason),
			Status:            "confirmed",
			PeriodKey:         line.PeriodKey,
			CreatedBy:         user.ID,
			CreatedByName:     user.Nickname,
			CreatedAt:         now,
		}
		if _, err := tx.Exec(
			`INSERT INTO adjustments (id, bank_line_id, category, signed_amount_cents, currency, reason, status, parent_adjustment_id, period_key, created_by, created_by_name, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, 'confirmed', '', ?, ?, ?, ?)`,
			adj.ID, adj.BankLineID, adj.Category, adj.SignedAmountCents, adj.Currency, adj.Reason, adj.PeriodKey, adj.CreatedBy, adj.CreatedByName, adj.CreatedAt,
		); err != nil {
			return nil, http.StatusInternalServerError, "DB_ERROR", err.Error()
		}
		createdAdjs = append(createdAdjs, adj)
		sumAdj += adjReq.SignedAmountCents
	}

	// Enforce exact bank line balance invariant:
	// Original Amount = Allocated + Adjusted + Remaining, with Remaining >= 0
	netUsed := sumAlloc + sumAdj
	newAlloc := line.AllocatedCents + sumAlloc
	newAdj := line.AdjustedCents + sumAdj
	newRem := line.AmountCents - newAlloc - newAdj
	if newRem < 0 {
		return nil, http.StatusConflict, "OVER_ALLOCATED", fmt.Sprintf("allocations (%d) + adjustments (%d) exceed bank line remaining (%d)", sumAlloc, sumAdj, line.RemainingCents)
	}
	newStatus := model.LineStatusPartial
	if newRem == 0 {
		newStatus = model.LineStatusReconciled
	}

	// Conditional optimistic update on bank_lines using version & remaining check
	updLine, err := tx.Exec(
		`UPDATE bank_lines
		 SET allocated_cents = allocated_cents + ?,
		     adjusted_cents = adjusted_cents + ?,
		     remaining_cents = amount_cents - (allocated_cents + ?) - (adjusted_cents + ?),
		     status = ?,
		     version = version + 1,
		     updated_at = ?
		 WHERE id = ? AND version = ? AND status != 'locked' AND (amount_cents - (allocated_cents + ?) - (adjusted_cents + ?)) >= 0`,
		sumAlloc, sumAdj, sumAlloc, sumAdj, newStatus, now, line.ID, line.Version, sumAlloc, sumAdj,
	)
	if err != nil {
		return nil, http.StatusInternalServerError, "DB_ERROR", err.Error()
	}
	if aff, _ := updLine.RowsAffected(); aff == 0 {
		return nil, http.StatusConflict, "CONCURRENT_CONFLICT", "bank line was concurrently modified or over-allocated"
	}

	// Track last financial adjuster on period for separation-of-duties review check
	if len(createdAdjs) > 0 {
		_, _ = tx.Exec(`UPDATE periods SET last_adjusted_by = ?, updated_at = ? WHERE account_id = ? AND period_key = ?`,
			user.ID, now, line.AccountID, line.PeriodKey)
	}

	s.logAudit(tx, user, "allocation.create", "bank_line", line.ID,
		fmt.Sprintf(`{"remaining":%d,"status":%q}`, line.RemainingCents, line.Status),
		fmt.Sprintf(`{"allocated":%d,"adjusted":%d,"remaining":%d,"status":%q,"net_used":%d}`, newAlloc, newAdj, newRem, newStatus, netUsed),
		req.Note,
	)

	if err := tx.Commit(); err != nil {
		return nil, http.StatusInternalServerError, "DB_ERROR", err.Error()
	}

	updatedLines, _ := s.queryBankLines("bl.id = ?", []any{line.ID}, 1)
	var updatedLine any
	if len(updatedLines) > 0 {
		updatedLine = updatedLines[0]
	}
	return map[string]any{
		"bank_line":   updatedLine,
		"allocations": createdAllocs,
		"adjustments": createdAdjs,
	}, http.StatusCreated, "", ""
}

func (s *Server) handleCreateAllocation(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant or supervisor role required to reconcile")
		return
	}
	var req CommitAllocationRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}

	// N:1 support: multiple bank lines allocated to one open item
	if len(req.BankLines) > 0 && req.OpenItemID != "" {
		results := []any{}
		for _, bl := range req.BankLines {
			subReq := CommitAllocationRequest{
				BankLineID:      bl.BankLineID,
				ExpectedVersion: bl.ExpectedVersion,
				Items:           []matcher.AllocationPreviewItem{{OpenItemID: req.OpenItemID, AmountCents: bl.AmountCents}},
				Note:            req.Note,
			}
			res, status, code, msg := s.commitSingleLineAllocation(user, subReq)
			if status >= 400 {
				writeError(w, status, code, msg)
				return
			}
			results = append(results, res)
		}
		writeJSON(w, http.StatusCreated, map[string]any{"results": results})
		return
	}

	res, status, code, msg := s.commitSingleLineAllocation(user, req)
	if status >= 400 {
		// Return latest visible state on 409 conflict so client can review
		if status == http.StatusConflict && req.BankLineID != "" {
			latest, _ := s.queryBankLines("bl.id = ?", []any{req.BankLineID}, 1)
			if len(latest) > 0 {
				writeError(w, status, code, msg, map[string]any{"current_bank_line": latest[0]})
				return
			}
		}
		writeError(w, status, code, msg)
		return
	}
	writeJSON(w, status, res)
}

// handleBatchConfirm ONLY confirms strictly unique zero-variance auto_confirmable matches.
// Ambiguous ties and non-zero variances (e.g., bank fees) are ALWAYS skipped for human review.
func (s *Server) handleBatchConfirm(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant or supervisor role required")
		return
	}
	var req struct {
		BankLineIDs []string `json:"bank_line_ids"`
		AccountID   string   `json:"account_id"`
		PeriodKey   string   `json:"period_key"`
	}
	_ = decodeJSON(r, &req)

	where := []string{"bl.remaining_cents > 0", "bl.status NOT IN ('reconciled','locked')"}
	args := []any{}
	if req.AccountID != "" && req.AccountID != "all" {
		where = append(where, "bl.account_id = ?")
		args = append(args, req.AccountID)
	}
	if req.PeriodKey != "" && req.PeriodKey != "all" {
		where = append(where, "bl.period_key = ?")
		args = append(args, req.PeriodKey)
	}
	lines, err := s.queryBankLines(strings.Join(where, " AND "), args, 100)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if len(req.BankLineIDs) > 0 {
		allow := make(map[string]bool)
		for _, id := range req.BankLineIDs {
			allow[id] = true
		}
		filtered := []model.BankLine{}
		for _, l := range lines {
			if allow[l.ID] {
				filtered = append(filtered, l)
			}
		}
		lines = filtered
	}

	rules := s.loadRules()
	accNames := s.accountNameMap()

	confirmed := []map[string]any{}
	skipped := []map[string]any{}
	failed := []map[string]any{}

	for i := range lines {
		// Re-query open items each iteration so previously confirmed items aren't double-suggested
		openItems, _ := s.queryOpenItems("status IN ('open','partial') AND remaining_cents > 0", nil, 500)
		sug := matcher.SuggestForLine(&lines[i], openItems, rules, nil, accNames, matcher.SuggestOptions{MaxResults: 4})
		if !sug.AutoConfirmable || len(sug.Candidates) == 0 {
			reason := sug.BlockReason
			if reason == "" {
				reason = "no_unique_zero_variance_match"
			}
			skipped = append(skipped, map[string]any{
				"bank_line_id": lines[i].ID,
				"reason":       reason,
			})
			continue
		}
		top := sug.Candidates[0]
		items := make([]matcher.AllocationPreviewItem, len(top.OpenItems))
		for k, oi := range top.OpenItems {
			items[k] = matcher.AllocationPreviewItem{OpenItemID: oi.ID, AmountCents: oi.RemainingCents}
		}
		_, status, code, msg := s.commitSingleLineAllocation(user, CommitAllocationRequest{
			BankLineID:      lines[i].ID,
			ExpectedVersion: lines[i].Version,
			Items:           items,
			Note:            "Batch confirmed unique zero-variance match",
		})
		if status >= 400 {
			failed = append(failed, map[string]any{
				"bank_line_id": lines[i].ID,
				"code":         code,
				"message":      msg,
			})
			continue
		}
		confirmed = append(confirmed, map[string]any{
			"bank_line_id":  lines[i].ID,
			"open_item_ids": top.OpenItemIDs,
			"amount_cents":  lines[i].RemainingCents,
		})
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"confirmed":       confirmed,
		"skipped":         skipped,
		"failed":          failed,
		"confirmed_count": len(confirmed),
		"skipped_count":   len(skipped),
		"failed_count":    len(failed),
	})
}

func (s *Server) handleInternalTransfer(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant or supervisor role required")
		return
	}
	var req struct {
		SourceLineID string `json:"source_line_id"`
		TargetLineID string `json:"target_line_id"`
		Note         string `json:"note"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	if req.SourceLineID == "" || req.TargetLineID == "" || req.SourceLineID == req.TargetLineID {
		writeError(w, http.StatusUnprocessableEntity, "VALIDATION_ERROR", "two distinct bank line IDs are required")
		return
	}

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	var l1, l2 model.BankLine
	if err := tx.QueryRow(`SELECT id, account_id, period_key, direction, amount_cents, currency, status, remaining_cents, version FROM bank_lines WHERE id = ?`, req.SourceLineID).
		Scan(&l1.ID, &l1.AccountID, &l1.PeriodKey, &l1.Direction, &l1.AmountCents, &l1.Currency, &l1.Status, &l1.RemainingCents, &l1.Version); err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "source bank line not found")
		return
	}
	if err := tx.QueryRow(`SELECT id, account_id, period_key, direction, amount_cents, currency, status, remaining_cents, version FROM bank_lines WHERE id = ?`, req.TargetLineID).
		Scan(&l2.ID, &l2.AccountID, &l2.PeriodKey, &l2.Direction, &l2.AmountCents, &l2.Currency, &l2.Status, &l2.RemainingCents, &l2.Version); err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "target bank line not found")
		return
	}
	if l1.AccountID == l2.AccountID {
		writeError(w, http.StatusUnprocessableEntity, "SAME_ACCOUNT", "internal transfer must pair two different accounts")
		return
	}
	if l1.Direction == l2.Direction {
		writeError(w, http.StatusUnprocessableEntity, "SAME_DIRECTION", "internal transfer must pair one outflow and one inflow")
		return
	}
	if !strings.EqualFold(l1.Currency, l2.Currency) {
		writeError(w, http.StatusUnprocessableEntity, "CURRENCY_MISMATCH", "internal transfer accounts must share the same currency in v1")
		return
	}
	if l1.RemainingCents <= 0 || l1.RemainingCents != l2.RemainingCents {
		writeError(w, http.StatusUnprocessableEntity, "AMOUNT_MISMATCH", "both lines must have identical positive remaining amount")
		return
	}
	if l1.Status == model.LineStatusLocked || l2.Status == model.LineStatusLocked {
		writeError(w, http.StatusConflict, "PERIOD_LOCKED", "cannot pair locked bank lines")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	amt := l1.RemainingCents
	note := strings.TrimSpace(req.Note)
	if note == "" {
		note = "内部账户划转配对（不计入收入）"
	}

	for _, pair := range [][2]model.BankLine{{l1, l2}, {l2, l1}} {
		cur, other := pair[0], pair[1]
		upd, err := tx.Exec(
			`UPDATE bank_lines SET allocated_cents = allocated_cents + ?, remaining_cents = 0, status = 'reconciled',
			 is_internal_transfer = 1, transfer_pair_line_id = ?, version = version + 1, updated_at = ?
			 WHERE id = ? AND version = ? AND remaining_cents = ?`,
			amt, other.ID, now, cur.ID, cur.Version, amt,
		)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
			return
		}
		if aff, _ := upd.RowsAffected(); aff == 0 {
			writeError(w, http.StatusConflict, "CONCURRENT_CONFLICT", "internal transfer line modified concurrently")
			return
		}
		if _, err := tx.Exec(
			`INSERT INTO allocations (id, bank_line_id, open_item_id, transfer_bank_line_id, allocation_type, signed_amount_cents, currency, fx_rate_num, fx_rate_den, fx_diff_cents, parent_allocation_id, is_reversed, period_key, note, created_by, created_by_name, created_at)
			 VALUES (?, ?, '', ?, 'internal_transfer', ?, ?, 1, 1, 0, '', 0, ?, ?, ?, ?, ?)`,
			"alloc-"+uuid.NewString()[:12], cur.ID, other.ID, amt, cur.Currency, cur.PeriodKey, note, user.ID, user.Nickname, now,
		); err != nil {
			writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
			return
		}
	}

	s.logAudit(tx, user, "allocation.internal_transfer", "bank_line", l1.ID, "", fmt.Sprintf(`{"pair":%q,"amount_cents":%d}`, l2.ID, amt), note)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"paired":         true,
		"source_line_id": l1.ID,
		"target_line_id": l2.ID,
		"amount_cents":   amt,
	})
}

func (s *Server) handleReverseAllocation(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant or supervisor role required")
		return
	}
	id := r.PathValue("id")
	var req struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &req)

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	var orig model.Allocation
	var isRev int
	err = tx.QueryRow(
		`SELECT id, bank_line_id, open_item_id, transfer_bank_line_id, allocation_type, signed_amount_cents, currency, is_reversed, period_key
		 FROM allocations WHERE id = ?`, id,
	).Scan(&orig.ID, &orig.BankLineID, &orig.OpenItemID, &orig.TransferBankLineID, &orig.AllocationType, &orig.SignedAmountCents, &orig.Currency, &isRev, &orig.PeriodKey)
	if err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "allocation not found")
		return
	}
	if isRev == 1 || orig.AllocationType == "reversal" {
		writeError(w, http.StatusConflict, "ALREADY_REVERSED", "allocation has already been reversed")
		return
	}

	var lineStatus string
	if err := tx.QueryRow(`SELECT status FROM bank_lines WHERE id = ?`, orig.BankLineID).Scan(&lineStatus); err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "bank line not found")
		return
	}
	if lineStatus == model.LineStatusLocked {
		writeError(w, http.StatusConflict, "PERIOD_LOCKED", "cannot reverse allocation in a locked period; reopen period first")
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	revID := "alloc-" + uuid.NewString()[:12]
	reason := strings.TrimSpace(req.Reason)
	if reason == "" {
		reason = "Unmatch reversal entry"
	}

	// Mark original reversed & insert counter-entry (-signed_amount_cents)
	if _, err := tx.Exec(`UPDATE allocations SET is_reversed = 1 WHERE id = ?`, orig.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if _, err := tx.Exec(
		`INSERT INTO allocations (id, bank_line_id, open_item_id, transfer_bank_line_id, allocation_type, signed_amount_cents, currency, fx_rate_num, fx_rate_den, fx_diff_cents, parent_allocation_id, is_reversed, period_key, note, created_by, created_by_name, created_at)
		 VALUES (?, ?, ?, ?, 'reversal', ?, ?, 1, 1, 0, ?, 0, ?, ?, ?, ?, ?)`,
		revID, orig.BankLineID, orig.OpenItemID, orig.TransferBankLineID, -orig.SignedAmountCents, orig.Currency, orig.ID, orig.PeriodKey, reason, user.ID, user.Nickname, now,
	); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}

	// Restore bank line balance
	if _, err := tx.Exec(
		`UPDATE bank_lines
		 SET allocated_cents = allocated_cents - ?,
		     remaining_cents = amount_cents - (allocated_cents - ?) - adjusted_cents,
		     status = CASE
		       WHEN (allocated_cents - ?) = 0 AND adjusted_cents = 0 THEN 'pending'
		       WHEN amount_cents - (allocated_cents - ?) - adjusted_cents = 0 THEN 'reconciled'
		       ELSE 'partial'
		     END,
		     is_internal_transfer = CASE WHEN ? = 'internal_transfer' THEN 0 ELSE is_internal_transfer END,
		     transfer_pair_line_id = CASE WHEN ? = 'internal_transfer' THEN '' ELSE transfer_pair_line_id END,
		     version = version + 1,
		     updated_at = ?
		 WHERE id = ?`,
		orig.SignedAmountCents, orig.SignedAmountCents, orig.SignedAmountCents, orig.SignedAmountCents,
		orig.AllocationType, orig.AllocationType, now, orig.BankLineID,
	); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}

	// Restore open item if match
	if orig.OpenItemID != "" {
		if _, err := tx.Exec(
			`UPDATE open_items
			 SET allocated_cents = MAX(0, allocated_cents - ?),
			     remaining_cents = amount_cents - MAX(0, allocated_cents - ?),
			     status = CASE WHEN MAX(0, allocated_cents - ?) = 0 THEN 'open' ELSE 'partial' END,
			     version = version + 1,
			     updated_at = ?
			 WHERE id = ?`,
			orig.SignedAmountCents, orig.SignedAmountCents, orig.SignedAmountCents, now, orig.OpenItemID,
		); err != nil {
			writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
			return
		}
	}

	// If internal transfer, also reverse counterpart leg
	if orig.AllocationType == "internal_transfer" && orig.TransferBankLineID != "" {
		var pairAllocID string
		if tx.QueryRow(`SELECT id FROM allocations WHERE bank_line_id = ? AND transfer_bank_line_id = ? AND is_reversed = 0 AND allocation_type = 'internal_transfer' LIMIT 1`,
			orig.TransferBankLineID, orig.BankLineID).Scan(&pairAllocID) == nil && pairAllocID != "" {
			_, _ = tx.Exec(`UPDATE allocations SET is_reversed = 1 WHERE id = ?`, pairAllocID)
			_, _ = tx.Exec(
				`INSERT INTO allocations (id, bank_line_id, open_item_id, transfer_bank_line_id, allocation_type, signed_amount_cents, currency, fx_rate_num, fx_rate_den, fx_diff_cents, parent_allocation_id, is_reversed, period_key, note, created_by, created_by_name, created_at)
				 VALUES (?, ?, '', ?, 'reversal', ?, ?, 1, 1, 0, ?, 0, ?, ?, ?, ?, ?)`,
				"alloc-"+uuid.NewString()[:12], orig.TransferBankLineID, orig.BankLineID, -orig.SignedAmountCents, orig.Currency, pairAllocID, orig.PeriodKey, reason, user.ID, user.Nickname, now,
			)
			_, _ = tx.Exec(
				`UPDATE bank_lines SET allocated_cents = MAX(0, allocated_cents - ?), remaining_cents = amount_cents - MAX(0, allocated_cents - ?) - adjusted_cents,
				 status = 'pending', is_internal_transfer = 0, transfer_pair_line_id = '', version = version + 1, updated_at = ? WHERE id = ?`,
				orig.SignedAmountCents, orig.SignedAmountCents, now, orig.TransferBankLineID,
			)
		}
	}

	s.logAudit(tx, user, "allocation.reverse", "allocation", orig.ID, "", fmt.Sprintf(`{"reversal_id":%q,"signed_amount_cents":%d}`, revID, -orig.SignedAmountCents), reason)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"reversed":            true,
		"reversal_id":         revID,
		"signed_amount_cents": -orig.SignedAmountCents,
	})
}

func (s *Server) handleCreateAdjustment(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant or supervisor role required")
		return
	}
	var req struct {
		BankLineID        string `json:"bank_line_id"`
		Category          string `json:"category"`
		SignedAmountCents int64  `json:"signed_amount_cents"`
		Reason            string `json:"reason"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON")
		return
	}
	res, status, code, msg := s.commitSingleLineAllocation(user, CommitAllocationRequest{
		BankLineID: req.BankLineID,
		Adjustments: []matcher.AdjustmentPreviewItem{{
			Category:          req.Category,
			SignedAmountCents: req.SignedAmountCents,
			Reason:            req.Reason,
		}},
		Note: req.Reason,
	})
	if status >= 400 {
		writeError(w, status, code, msg)
		return
	}
	writeJSON(w, status, res)
}

func (s *Server) handleReverseAdjustment(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if !user.CanReconcile() {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "accountant or supervisor role required")
		return
	}
	id := r.PathValue("id")
	var req struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &req)

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	var orig model.Adjustment
	err = tx.QueryRow(`SELECT id, bank_line_id, category, signed_amount_cents, currency, status, period_key FROM adjustments WHERE id = ?`, id).
		Scan(&orig.ID, &orig.BankLineID, &orig.Category, &orig.SignedAmountCents, &orig.Currency, &orig.Status, &orig.PeriodKey)
	if err != nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "adjustment not found")
		return
	}
	if orig.Status == "reversed" {
		writeError(w, http.StatusConflict, "ALREADY_REVERSED", "adjustment already reversed")
		return
	}
	var lineStatus string
	if tx.QueryRow(`SELECT status FROM bank_lines WHERE id = ?`, orig.BankLineID).Scan(&lineStatus) == nil && lineStatus == model.LineStatusLocked {
		writeError(w, http.StatusConflict, "PERIOD_LOCKED", "cannot reverse adjustment in locked period")
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	revID := "adj-" + uuid.NewString()[:12]
	reason := strings.TrimSpace(req.Reason)
	if reason == "" {
		reason = "Reversed adjustment"
	}
	_, _ = tx.Exec(`UPDATE adjustments SET status = 'reversed' WHERE id = ?`, orig.ID)
	_, _ = tx.Exec(
		`INSERT INTO adjustments (id, bank_line_id, category, signed_amount_cents, currency, reason, status, parent_adjustment_id, period_key, created_by, created_by_name, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, 'reversed', ?, ?, ?, ?, ?)`,
		revID, orig.BankLineID, orig.Category, -orig.SignedAmountCents, orig.Currency, reason, orig.ID, orig.PeriodKey, user.ID, user.Nickname, now,
	)
	_, _ = tx.Exec(
		`UPDATE bank_lines
		 SET adjusted_cents = adjusted_cents - ?,
		     remaining_cents = amount_cents - allocated_cents - (adjusted_cents - ?),
		     status = CASE
		       WHEN allocated_cents = 0 AND (adjusted_cents - ?) = 0 THEN 'pending'
		       WHEN amount_cents - allocated_cents - (adjusted_cents - ?) = 0 THEN 'reconciled'
		       ELSE 'partial'
		     END,
		     version = version + 1,
		     updated_at = ?
		 WHERE id = ?`,
		orig.SignedAmountCents, orig.SignedAmountCents, orig.SignedAmountCents, orig.SignedAmountCents, now, orig.BankLineID,
	)
	s.logAudit(tx, user, "adjustment.reverse", "adjustment", orig.ID, "", fmt.Sprintf(`{"reversal_id":%q}`, revID), reason)
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reversed": true, "reversal_id": revID})
}
