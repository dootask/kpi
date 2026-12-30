package repo

import (
	"database/sql"
	"strings"
	"time"

	"github.com/dootask/asset-hub/internal/model"
)

type UpsertBorrowPayload struct {
	AssetID           string
	BorrowOperationID string
	Borrower          *string
	NotifyUserID      *string
	NotifyLocale      *string
	PlannedReturnDate *string
}

func scanBorrowRecord(scanner interface{ Scan(dest ...any) error }) (*model.BorrowRecord, error) {
	var b model.BorrowRecord
	var borrower, notifyUID, notifyLocale, planned, retOpID, retOpDate, overdueAt, extTodo sql.NullString
	if err := scanner.Scan(
		&b.ID, &b.AssetID, &b.BorrowOperationID, &borrower, &notifyUID, &notifyLocale,
		&planned, &b.Status, &retOpID, &retOpDate, &overdueAt, &extTodo, &b.CreatedAt, &b.UpdatedAt,
	); err != nil {
		return nil, err
	}
	b.Borrower = nullStrPtr(borrower)
	b.NotifyUserID = nullStrPtr(notifyUID)
	b.NotifyLocale = nullStrPtr(notifyLocale)
	b.PlannedReturnDate = nullStrPtr(planned)
	b.ReturnOperationID = nullStrPtr(retOpID)
	b.ReturnOperationDate = nullStrPtr(retOpDate)
	b.OverdueNotifiedAt = nullStrPtr(overdueAt)
	b.ExternalTodoID = nullStrPtr(extTodo)
	return &b, nil
}

const borrowCols = `id, asset_id, borrow_operation_id, borrower, notify_user_id, notify_locale, planned_return_date, status, return_operation_id, return_operation_date, overdue_notified_at, external_todo_id, created_at, updated_at`

func (s *Store) GetBorrowRecordByID(id string) (*model.BorrowRecord, error) {
	b, err := scanBorrowRecord(s.DB.QueryRow(`SELECT `+borrowCols+` FROM asset_borrow_records WHERE id = ?`, id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return b, err
}

func (s *Store) UpsertBorrowRecord(payload UpsertBorrowPayload) (*model.BorrowRecord, error) {
	var existingID string
	err := s.DB.QueryRow(`SELECT id FROM asset_borrow_records WHERE borrow_operation_id = ?`, payload.BorrowOperationID).Scan(&existingID)
	var borrower, notifyUID, notifyLocale, planned any
	if payload.Borrower != nil && strings.TrimSpace(*payload.Borrower) != "" {
		borrower = strings.TrimSpace(*payload.Borrower)
	}
	if payload.NotifyUserID != nil && strings.TrimSpace(*payload.NotifyUserID) != "" {
		notifyUID = strings.TrimSpace(*payload.NotifyUserID)
	}
	if payload.NotifyLocale != nil && strings.TrimSpace(*payload.NotifyLocale) != "" {
		notifyLocale = strings.TrimSpace(*payload.NotifyLocale)
	}
	if payload.PlannedReturnDate != nil && strings.TrimSpace(*payload.PlannedReturnDate) != "" {
		planned = strings.TrimSpace(*payload.PlannedReturnDate)
	}

	if err == nil && existingID != "" {
		if _, err := s.DB.Exec(
			`UPDATE asset_borrow_records
			 SET borrower = COALESCE(?, borrower),
			     planned_return_date = COALESCE(?, planned_return_date),
			     notify_user_id = COALESCE(?, notify_user_id),
			     notify_locale = COALESCE(?, notify_locale),
			     updated_at = datetime('now')
			 WHERE id = ?`,
			borrower, planned, notifyUID, notifyLocale, existingID,
		); err != nil {
			return nil, err
		}
		return s.GetBorrowRecordByID(existingID)
	}

	id := "BOR-" + strings.ToUpper(shortUUID(8))
	if _, err := s.DB.Exec(
		`INSERT INTO asset_borrow_records (
		   id, asset_id, borrow_operation_id, borrower, notify_user_id, notify_locale, planned_return_date, status, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', datetime('now'), datetime('now'))`,
		id, payload.AssetID, payload.BorrowOperationID, borrower, notifyUID, notifyLocale, planned,
	); err != nil {
		return nil, err
	}
	return s.GetBorrowRecordByID(id)
}

func (s *Store) MarkBorrowRecordReturned(assetID, returnOperationID string) (*model.BorrowRecord, error) {
	var recID string
	err := s.DB.QueryRow(
		`SELECT id FROM asset_borrow_records WHERE asset_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`,
		assetID,
	).Scan(&recID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if _, err := s.DB.Exec(
		`UPDATE asset_borrow_records
		 SET status = 'returned', return_operation_id = ?, return_operation_date = datetime('now'), updated_at = datetime('now')
		 WHERE id = ?`,
		returnOperationID, recID,
	); err != nil {
		return nil, err
	}
	return s.GetBorrowRecordByID(recID)
}

func (s *Store) MarkBorrowRecordOverdueNotified(id string) error {
	_, err := s.DB.Exec(
		`UPDATE asset_borrow_records SET overdue_notified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
		id,
	)
	return err
}

func (s *Store) ListOverdueBorrowRecords(referenceDate string) ([]model.OverdueBorrowRecord, error) {
	target := strings.TrimSpace(referenceDate)
	if target == "" {
		target = time.Now().UTC().Format("2006-01-02")
	}
	rows, err := s.DB.Query(
		`SELECT abr.id, abr.asset_id, abr.borrow_operation_id, abr.borrower, abr.notify_user_id, abr.notify_locale,
		        abr.planned_return_date, abr.status, abr.return_operation_id, abr.return_operation_date,
		        abr.overdue_notified_at, abr.external_todo_id, abr.created_at, abr.updated_at,
		        assets.name, assets.owner
		 FROM asset_borrow_records abr
		 JOIN assets ON assets.id = abr.asset_id
		 WHERE abr.status = 'active'
		   AND assets.deleted_at IS NULL
		   AND abr.planned_return_date IS NOT NULL
		   AND date(abr.planned_return_date) < date(?)
		 ORDER BY abr.planned_return_date ASC, abr.created_at ASC`,
		target,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.OverdueBorrowRecord{}
	for rows.Next() {
		var r model.OverdueBorrowRecord
		var borrower, notifyUID, notifyLocale, planned, retOpID, retOpDate, overdueAt, extTodo sql.NullString
		if err := rows.Scan(
			&r.ID, &r.AssetID, &r.BorrowOperationID, &borrower, &notifyUID, &notifyLocale,
			&planned, &r.Status, &retOpID, &retOpDate, &overdueAt, &extTodo, &r.CreatedAt, &r.UpdatedAt,
			&r.AssetName, &r.AssetOwner,
		); err != nil {
			return nil, err
		}
		r.Borrower = nullStrPtr(borrower)
		r.NotifyUserID = nullStrPtr(notifyUID)
		r.NotifyLocale = nullStrPtr(notifyLocale)
		r.PlannedReturnDate = nullStrPtr(planned)
		r.ReturnOperationID = nullStrPtr(retOpID)
		r.ReturnOperationDate = nullStrPtr(retOpDate)
		r.OverdueNotifiedAt = nullStrPtr(overdueAt)
		r.ExternalTodoID = nullStrPtr(extTodo)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) HandleBorrowOperationCreated(assetID string, op *model.AssetOperation, notifyUserID, notifyLocale string) {
	var borrowerPtr, plannedPtr, uidPtr, locPtr *string
	if b := model.ExtractOwnerFromOperationMetadata(op.Metadata); b != "" {
		borrowerPtr = &b
	}
	if tpl := model.ExtractOperationTemplateMetadata(op.Metadata); tpl != nil && tpl.Values != nil {
		if raw, ok := tpl.Values["returnPlan"].(string); ok && strings.TrimSpace(raw) != "" {
			v := strings.TrimSpace(raw)
			plannedPtr = &v
		}
	}
	if strings.TrimSpace(notifyUserID) != "" {
		v := strings.TrimSpace(notifyUserID)
		uidPtr = &v
	}
	if strings.TrimSpace(notifyLocale) != "" {
		v := strings.TrimSpace(notifyLocale)
		locPtr = &v
	}
	_, _ = s.UpsertBorrowRecord(UpsertBorrowPayload{
		AssetID:           assetID,
		BorrowOperationID: op.ID,
		Borrower:          borrowerPtr,
		NotifyUserID:      uidPtr,
		NotifyLocale:      locPtr,
		PlannedReturnDate: plannedPtr,
	})
}

func (s *Store) HandleReturnOperationCreated(assetID, returnOpID string) {
	_, _ = s.MarkBorrowRecordReturned(assetID, returnOpID)
}
