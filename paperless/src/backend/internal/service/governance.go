package service

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/dootask/paperless/internal/model"
)

// Physical Custody & Loans

type CheckoutInput struct {
	CustodyID    string `json:"custody_id"`
	DocumentID   string `json:"document_id"`
	RevisionID   string `json:"revision_id"`
	BorrowerID   int64  `json:"borrower_id"`
	BorrowerName string `json:"borrower_name"`
	Purpose      string `json:"purpose"`
	DueDays      int    `json:"due_days"`
	DueAt        string `json:"due_at"`
}

func (s *Service) CheckoutPhysical(user *model.User, in CheckoutInput) (*model.Loan, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return nil, NewAppError(403, "forbidden", "Auditors cannot check out originals")
	}
	if strings.TrimSpace(in.Purpose) == "" {
		return nil, NewAppError(422, "invalid_request", "Loan purpose is required")
	}
	if in.BorrowerID <= 0 {
		in.BorrowerID = user.ID
		in.BorrowerName = user.Nickname
	}
	if strings.TrimSpace(in.BorrowerName) == "" {
		in.BorrowerName = fmt.Sprintf("Member #%d", in.BorrowerID)
	}

	var custID, docID, revID, custStatus, fondID, sec, docNo, docTitle, barcode string
	var ownerID int64
	var err error
	if in.CustodyID != "" {
		err = s.Store.DB.QueryRow(
			`SELECT c.id, c.document_id, c.revision_id, c.status, c.physical_barcode, d.fond_id, d.security_level, d.owner_id, d.doc_no, d.title
			 FROM custody c JOIN documents d ON d.id = c.document_id WHERE c.id = ?`,
			in.CustodyID,
		).Scan(&custID, &docID, &revID, &custStatus, &barcode, &fondID, &sec, &ownerID, &docNo, &docTitle)
	} else {
		revFilter := in.RevisionID
		if revFilter == "" {
			_ = s.Store.DB.QueryRow(`SELECT current_revision_id FROM documents WHERE id = ?`, in.DocumentID).Scan(&revFilter)
		}
		err = s.Store.DB.QueryRow(
			`SELECT c.id, c.document_id, c.revision_id, c.status, c.physical_barcode, d.fond_id, d.security_level, d.owner_id, d.doc_no, d.title
			 FROM custody c JOIN documents d ON d.id = c.document_id
			 WHERE c.document_id = ? AND c.revision_id = ? LIMIT 1`,
			in.DocumentID, revFilter,
		).Scan(&custID, &docID, &revID, &custStatus, &barcode, &fondID, &sec, &ownerID, &docNo, &docTitle)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewAppError(404, "not_found", "Physical custody record not found")
	}
	if err != nil {
		return nil, err
	}

	if !s.CanViewDoc(user, sc, fondID, sec, ownerID, docID) {
		return nil, NewAppError(403, "forbidden", "Insufficient clearance for this document")
	}
	if !s.CanEditDoc(user, sc, fondID, ownerID) && !sc.IsArchivist && !sc.IsAdmin {
		return nil, NewAppError(403, "forbidden", "Only archivists, admins, or document owners can release physical originals")
	}

	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Re-check status inside transaction for atomicity
	_ = tx.QueryRow(`SELECT status FROM custody WHERE id = ?`, custID).Scan(&custStatus)

	// Single-active-loan invariant
	if custStatus != model.CustodyInCabinet {
		return nil, NewAppError(409, "already_checked_out", fmt.Sprintf("Physical original is currently '%s' and cannot be checked out", custStatus))
	}
	var activeLoans int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM loans WHERE custody_id = ? AND status IN ('active','overdue','pending_inspect')`, custID).Scan(&activeLoans)
	if activeLoans > 0 {
		return nil, NewAppError(409, "already_checked_out", "Physical original already has an active loan")
	}

	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)
	dueStr := strings.TrimSpace(in.DueAt)
	if dueStr == "" {
		days := in.DueDays
		if days <= 0 || days > 90 {
			days = 7
		}
		dueStr = now.AddDate(0, 0, days).Format(time.RFC3339)
	} else if len(dueStr) == 10 {
		dueStr = dueStr + "T18:00:00Z"
	}

	var loanCnt int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM loans`).Scan(&loanCnt)
	loanNo := fmt.Sprintf("LN-%s-%04d", now.Format("2006"), loanCnt+1)
	loanID := newID("loan")

	res, err := tx.Exec(
		`UPDATE custody SET status = 'checked_out', current_loan_id = ?, version = version + 1, updated_at = ?
		 WHERE id = ? AND status = 'in_cabinet'`,
		loanID, nowStr, custID,
	)
	if err != nil {
		return nil, err
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		return nil, NewAppError(409, "already_checked_out", "Concurrent checkout conflict")
	}

	if _, err := tx.Exec(
		`INSERT INTO loans(id, loan_no, custody_id, document_id, revision_id, borrower_id, borrower_name, approver_id, approver_name, purpose, checkout_at, due_at, status, renew_count, version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, 1, ?, ?)`,
		loanID, loanNo, custID, docID, revID, in.BorrowerID, in.BorrowerName, user.ID, user.Nickname, strings.TrimSpace(in.Purpose), nowStr, dueStr, nowStr, nowStr,
	); err != nil {
		return nil, err
	}

	s.RecordAudit(tx, user, "custody.checkout", "document", docID, fmt.Sprintf("%s (%s)", loanNo, barcode), "in_cabinet", "checked_out", in.Purpose, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &model.Loan{
		ID:              loanID,
		LoanNo:          loanNo,
		CustodyID:       custID,
		DocumentID:      docID,
		RevisionID:      revID,
		DocNo:           docNo,
		DocTitle:        docTitle,
		PhysicalBarcode: barcode,
		BorrowerID:      in.BorrowerID,
		BorrowerName:    in.BorrowerName,
		ApproverID:      user.ID,
		ApproverName:    user.Nickname,
		Purpose:         strings.TrimSpace(in.Purpose),
		CheckoutAt:      nowStr,
		DueAt:           dueStr,
		Status:          model.LoanStatusActive,
		Version:         1,
		CreatedAt:       nowStr,
		UpdatedAt:       nowStr,
	}, nil
}

func (s *Service) RenewLoan(user *model.User, loanID string, extraDays int, reason string) (*model.Loan, error) {
	if extraDays <= 0 || extraDays > 60 {
		extraDays = 7
	}
	sc := s.ResolveScope(user)
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var l model.Loan
	var fondID string
	var ownerID int64
	err = tx.QueryRow(
		`SELECT l.id, l.loan_no, l.custody_id, l.document_id, l.revision_id, l.borrower_id, l.borrower_name,
		        l.due_at, l.status, l.renew_count, d.fond_id, d.owner_id
		 FROM loans l JOIN documents d ON d.id = l.document_id WHERE l.id = ?`,
		loanID,
	).Scan(&l.ID, &l.LoanNo, &l.CustodyID, &l.DocumentID, &l.RevisionID, &l.BorrowerID, &l.BorrowerName, &l.DueAt, &l.Status, &l.RenewCount, &fondID, &ownerID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewAppError(404, "not_found", "Loan not found")
	}
	if err != nil {
		return nil, err
	}
	if !s.CanEditDoc(user, sc, fondID, ownerID) && l.BorrowerID != user.ID {
		return nil, NewAppError(403, "forbidden", "Insufficient permission to renew loan")
	}
	if l.Status != model.LoanStatusActive && l.Status != model.LoanStatusOverdue {
		return nil, NewAppError(409, "invalid_transition", "Only active or overdue loans can be renewed")
	}

	baseTime, err := time.Parse(time.RFC3339, l.DueAt)
	if err != nil || baseTime.Before(time.Now().UTC()) {
		baseTime = time.Now().UTC()
	}
	newDue := baseTime.AddDate(0, 0, extraDays).Format(time.RFC3339)
	now := nowUTC()
	if _, err := tx.Exec(
		`UPDATE loans SET due_at=?, status='active', renew_count=renew_count+1, version=version+1, updated_at=? WHERE id=?`,
		newDue, now, loanID,
	); err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "loan.renew", "document", l.DocumentID, l.LoanNo, l.DueAt, newDue, reason, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	l.DueAt = newDue
	l.Status = model.LoanStatusActive
	l.RenewCount++
	l.UpdatedAt = now
	return &l, nil
}

type ReturnLoanInput struct {
	Stage        string `json:"stage"` // pending_inspect | returned
	InspectNotes string `json:"inspect_notes"`
}

func (s *Service) ReturnLoan(user *model.User, loanID string, in ReturnLoanInput) (*model.Loan, error) {
	sc := s.ResolveScope(user)
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var l model.Loan
	var fondID string
	var ownerID int64
	err = tx.QueryRow(
		`SELECT l.id, l.loan_no, l.custody_id, l.document_id, l.revision_id, l.borrower_id, l.borrower_name, l.status, d.fond_id, d.owner_id
		 FROM loans l JOIN documents d ON d.id = l.document_id WHERE l.id = ?`,
		loanID,
	).Scan(&l.ID, &l.LoanNo, &l.CustodyID, &l.DocumentID, &l.RevisionID, &l.BorrowerID, &l.BorrowerName, &l.Status, &fondID, &ownerID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewAppError(404, "not_found", "Loan not found")
	}
	if err != nil {
		return nil, err
	}
	if !s.CanEditDoc(user, sc, fondID, ownerID) && l.BorrowerID != user.ID {
		return nil, NewAppError(403, "forbidden", "Insufficient permission to return loan")
	}
	if l.Status == model.LoanStatusReturned || l.Status == model.LoanStatusLost {
		return nil, NewAppError(409, "invalid_transition", "Loan is already closed")
	}

	now := nowUTC()
	targetStage := in.Stage
	if targetStage == "" {
		targetStage = model.LoanStatusReturned
	}

	if targetStage == model.LoanStatusPendingInspect {
		if _, err := tx.Exec(`UPDATE loans SET status='pending_inspect', inspect_notes=?, version=version+1, updated_at=? WHERE id=?`, in.InspectNotes, now, loanID); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE custody SET status='pending_inspect', version=version+1, updated_at=? WHERE id=?`, now, l.CustodyID); err != nil {
			return nil, err
		}
		l.Status = model.LoanStatusPendingInspect
	} else {
		if _, err := tx.Exec(`UPDATE loans SET status='returned', returned_at=?, inspect_notes=?, version=version+1, updated_at=? WHERE id=?`, now, in.InspectNotes, now, loanID); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE custody SET status='in_cabinet', current_loan_id='', version=version+1, updated_at=? WHERE id=?`, now, l.CustodyID); err != nil {
			return nil, err
		}
		l.Status = model.LoanStatusReturned
		l.ReturnedAt = now
	}
	l.InspectNotes = in.InspectNotes
	l.UpdatedAt = now

	s.RecordAudit(tx, user, "loan.return", "document", l.DocumentID, l.LoanNo, "checked_out", l.Status, in.InspectNotes, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &l, nil
}

func (s *Service) ReportLoanLoss(user *model.User, loanID, disposition string) (*model.Loan, error) {
	sc := s.ResolveScope(user)
	if strings.TrimSpace(disposition) == "" {
		return nil, NewAppError(422, "invalid_request", "Loss disposition plan is required")
	}
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var l model.Loan
	var fondID string
	var ownerID int64
	err = tx.QueryRow(
		`SELECT l.id, l.loan_no, l.custody_id, l.document_id, l.status, d.fond_id, d.owner_id
		 FROM loans l JOIN documents d ON d.id = l.document_id WHERE l.id = ?`,
		loanID,
	).Scan(&l.ID, &l.LoanNo, &l.CustodyID, &l.DocumentID, &l.Status, &fondID, &ownerID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewAppError(404, "not_found", "Loan not found")
	}
	if err != nil {
		return nil, err
	}
	if !s.CanEditDoc(user, sc, fondID, ownerID) {
		return nil, NewAppError(403, "forbidden", "Only archivists, admins, or document owners can record loss disposition")
	}
	now := nowUTC()
	if _, err := tx.Exec(`UPDATE loans SET status='lost', loss_disposition=?, version=version+1, updated_at=? WHERE id=?`, disposition, now, loanID); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`UPDATE custody SET status='lost', notes=?, version=version+1, updated_at=? WHERE id=?`, disposition, now, l.CustodyID); err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "loan.loss", "document", l.DocumentID, l.LoanNo, l.Status, "lost", disposition, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	l.Status = model.LoanStatusLost
	l.LossDisposition = disposition
	l.UpdatedAt = now
	return &l, nil
}

func (s *Service) ListCustodyAndLoans(user *model.User, cabinetQuery string) ([]model.Custody, []model.Loan, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return []model.Custody{}, []model.Loan{}, nil
	}
	qLower := strings.ToLower(strings.TrimSpace(cabinetQuery))

	custList := []model.Custody{}
	cRows, err := s.Store.DB.Query(
		`SELECT c.id, c.document_id, c.revision_id, d.doc_no, d.title, COALESCE(r.rev_no,1), COALESCE(f.name,''),
		        d.fond_id, d.security_level, d.owner_id, c.cabinet_code, c.folder_no, c.physical_barcode,
		        c.status, c.current_loan_id, c.destroyed_approved_by, c.destroyed_at, c.notes, c.version, c.updated_at
		 FROM custody c
		 JOIN documents d ON d.id = c.document_id
		 LEFT JOIN revisions r ON r.id = c.revision_id
		 LEFT JOIN fonds f ON f.id = d.fond_id
		 ORDER BY CASE WHEN c.status = 'checked_out' THEN 0 WHEN c.status = 'pending_inspect' THEN 1 ELSE 2 END, c.updated_at DESC`,
	)
	if err == nil {
		type rawCust struct {
			c       model.Custody
			fondID  string
			sec     string
			ownerID int64
		}
		var rawList []rawCust
		for cRows.Next() {
			var rc rawCust
			if cRows.Scan(&rc.c.ID, &rc.c.DocumentID, &rc.c.RevisionID, &rc.c.DocNo, &rc.c.DocTitle, &rc.c.RevNo, &rc.c.FondName,
				&rc.fondID, &rc.sec, &rc.ownerID, &rc.c.CabinetCode, &rc.c.FolderNo, &rc.c.PhysicalBarcode,
				&rc.c.Status, &rc.c.CurrentLoanID, &rc.c.DestroyedApprovedBy, &rc.c.DestroyedAt, &rc.c.Notes, &rc.c.Version, &rc.c.UpdatedAt) == nil {
				rawList = append(rawList, rc)
			}
		}
		cRows.Close()
		for _, rc := range rawList {
			c := rc.c
			if !s.CanViewDoc(user, sc, rc.fondID, rc.sec, rc.ownerID, c.DocumentID) {
				continue
			}
			if qLower != "" {
				hay := strings.ToLower(c.CabinetCode + " " + c.FolderNo + " " + c.PhysicalBarcode + " " + c.DocNo + " " + c.DocTitle)
				if !strings.Contains(hay, qLower) {
					continue
				}
			}
			if c.CurrentLoanID != "" {
				_ = s.Store.DB.QueryRow(`SELECT borrower_name, due_at FROM loans WHERE id = ?`, c.CurrentLoanID).Scan(&c.CurrentBorrowerName, &c.CurrentDueAt)
			}
			custList = append(custList, c)
		}
	}

	loans := []model.Loan{}
	lRows, err := s.Store.DB.Query(
		`SELECT l.id, l.loan_no, l.custody_id, l.document_id, l.revision_id, d.doc_no, d.title, COALESCE(r.rev_no,1),
		        c.physical_barcode, c.cabinet_code, c.folder_no, d.fond_id, d.security_level, d.owner_id,
		        l.borrower_id, l.borrower_name, l.approver_id, l.approver_name, l.purpose,
		        l.checkout_at, l.due_at, l.returned_at, l.status, l.renew_count, l.inspect_notes, l.loss_disposition, l.version, l.created_at, l.updated_at
		 FROM loans l
		 JOIN custody c ON c.id = l.custody_id
		 JOIN documents d ON d.id = l.document_id
		 LEFT JOIN revisions r ON r.id = l.revision_id
		 ORDER BY CASE WHEN l.status IN ('overdue','active','pending_inspect') THEN 0 ELSE 1 END, l.created_at DESC`,
	)
	if err == nil {
		type rawLoan struct {
			l       model.Loan
			fondID  string
			sec     string
			ownerID int64
		}
		var rawLoans []rawLoan
		for lRows.Next() {
			var rl rawLoan
			if lRows.Scan(&rl.l.ID, &rl.l.LoanNo, &rl.l.CustodyID, &rl.l.DocumentID, &rl.l.RevisionID, &rl.l.DocNo, &rl.l.DocTitle, &rl.l.RevNo,
				&rl.l.PhysicalBarcode, &rl.l.CabinetCode, &rl.l.FolderNo, &rl.fondID, &rl.sec, &rl.ownerID,
				&rl.l.BorrowerID, &rl.l.BorrowerName, &rl.l.ApproverID, &rl.l.ApproverName, &rl.l.Purpose,
				&rl.l.CheckoutAt, &rl.l.DueAt, &rl.l.ReturnedAt, &rl.l.Status, &rl.l.RenewCount, &rl.l.InspectNotes, &rl.l.LossDisposition, &rl.l.Version, &rl.l.CreatedAt, &rl.l.UpdatedAt) == nil {
				rawLoans = append(rawLoans, rl)
			}
		}
		lRows.Close()
		for _, rl := range rawLoans {
			l := rl.l
			if !s.CanViewDoc(user, sc, rl.fondID, rl.sec, rl.ownerID, l.DocumentID) && l.BorrowerID != user.ID {
				continue
			}
			if qLower != "" {
				hay := strings.ToLower(l.LoanNo + " " + l.PhysicalBarcode + " " + l.DocNo + " " + l.DocTitle + " " + l.BorrowerName)
				if !strings.Contains(hay, qLower) {
					continue
				}
			}
			loans = append(loans, l)
		}
	}
	return custList, loans, nil
}

// Electronic Access Grants

type CreateAccessGrantInput struct {
	DocumentID    string `json:"document_id"`
	RevisionID    string `json:"revision_id"`
	GranteeID     int64  `json:"grantee_id"`
	GranteeName   string `json:"grantee_name"`
	Purpose       string `json:"purpose"`
	AllowDownload bool   `json:"allow_download"`
	WatermarkText string `json:"watermark_text"`
	ExpireHours   int    `json:"expire_hours"`
	ExpiresAt     string `json:"expires_at"`
}

func (s *Service) CreateAccessGrant(user *model.User, in CreateAccessGrantInput) (*model.AccessGrant, error) {
	sc := s.ResolveScope(user)
	det, err := s.GetDocumentDetail(user, in.DocumentID)
	if err != nil {
		return nil, err
	}
	if !s.CanEditDoc(user, sc, det.Document.FondID, det.Document.OwnerID) {
		return nil, NewAppError(403, "forbidden", "Insufficient permission to grant electronic access")
	}
	if in.GranteeID <= 0 {
		return nil, NewAppError(422, "invalid_request", "Grantee member is required")
	}
	if strings.TrimSpace(in.Purpose) == "" {
		return nil, NewAppError(422, "invalid_request", "Access purpose is required")
	}
	if strings.TrimSpace(in.GranteeName) == "" {
		in.GranteeName = fmt.Sprintf("Member #%d", in.GranteeID)
	}
	revID := in.RevisionID
	if revID == "" {
		revID = det.Document.CurrentRevisionID
	}
	now := time.Now().UTC()
	exp := strings.TrimSpace(in.ExpiresAt)
	if exp == "" {
		hrs := in.ExpireHours
		if hrs <= 0 || hrs > 24*90 {
			hrs = 72
		}
		exp = now.Add(time.Duration(hrs) * time.Hour).Format(time.RFC3339)
	} else if len(exp) == 10 {
		exp = exp + "T23:59:59Z"
	}
	wm := strings.TrimSpace(in.WatermarkText)
	if wm == "" {
		wm = fmt.Sprintf("%s · %s · %s", in.GranteeName, strings.TrimSpace(in.Purpose), now.Format("2006-01-02"))
	}
	allowDL := 0
	if in.AllowDownload {
		allowDL = 1
	}
	id := newID("grant")
	nowStr := now.Format(time.RFC3339)
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(
		`INSERT INTO access_grants(id, document_id, revision_id, grantee_id, grantee_name, purpose, allow_download, watermark_text, expires_at, granted_by, granted_by_name, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, det.Document.ID, revID, in.GranteeID, in.GranteeName, strings.TrimSpace(in.Purpose), allowDL, wm, exp, user.ID, user.Nickname, nowStr,
	); err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "access_grant.create", "document", det.Document.ID, det.Document.DocNo, "", fmt.Sprintf("grantee=%s download=%v", in.GranteeName, in.AllowDownload), in.Purpose, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.AccessGrant{
		ID:            id,
		DocumentID:    det.Document.ID,
		RevisionID:    revID,
		DocNo:         det.Document.DocNo,
		DocTitle:      det.Document.Title,
		GranteeID:     in.GranteeID,
		GranteeName:   in.GranteeName,
		Purpose:       strings.TrimSpace(in.Purpose),
		AllowDownload: in.AllowDownload,
		WatermarkText: wm,
		ExpiresAt:     exp,
		GrantedBy:     user.ID,
		GrantedByName: user.Nickname,
		IsActive:      true,
		CreatedAt:     nowStr,
	}, nil
}

func (s *Service) RevokeAccessGrant(user *model.User, grantID, reason string) error {
	sc := s.ResolveScope(user)
	var docID, fondID, docNo string
	var ownerID, grantedBy int64
	err := s.Store.DB.QueryRow(
		`SELECT g.document_id, g.granted_by, d.fond_id, d.owner_id, d.doc_no
		 FROM access_grants g JOIN documents d ON d.id = g.document_id WHERE g.id = ?`,
		grantID,
	).Scan(&docID, &grantedBy, &fondID, &ownerID, &docNo)
	if errors.Is(err, sql.ErrNoRows) {
		return NewAppError(404, "not_found", "Access grant not found")
	}
	if err != nil {
		return err
	}
	if !s.CanEditDoc(user, sc, fondID, ownerID) && grantedBy != user.ID {
		return NewAppError(403, "forbidden", "Insufficient permission to revoke grant")
	}
	now := nowUTC()
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`UPDATE access_grants SET revoked_at = ?, revoked_by = ? WHERE id = ?`, now, user.ID, grantID)
	if err != nil {
		return err
	}
	s.RecordAudit(tx, user, "access_grant.revoke", "document", docID, docNo, "active", "revoked", reason, "ui", "")
	return tx.Commit()
}

func (s *Service) ListAccessGrants(user *model.User) ([]model.AccessGrant, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return []model.AccessGrant{}, nil
	}
	now := nowUTC()
	rows, err := s.Store.DB.Query(
		`SELECT g.id, g.document_id, g.revision_id, d.doc_no, d.title, d.fond_id, d.security_level, d.owner_id,
		        g.grantee_id, g.grantee_name, g.purpose, g.allow_download, g.watermark_text,
		        g.expires_at, g.revoked_at, g.revoked_by, g.granted_by, g.granted_by_name, g.created_at
		 FROM access_grants g JOIN documents d ON d.id = g.document_id
		 ORDER BY g.created_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	type rawGrant struct {
		g       model.AccessGrant
		fondID  string
		sec     string
		ownerID int64
	}
	var rawList []rawGrant
	for rows.Next() {
		var rg rawGrant
		var ad int
		if rows.Scan(&rg.g.ID, &rg.g.DocumentID, &rg.g.RevisionID, &rg.g.DocNo, &rg.g.DocTitle, &rg.fondID, &rg.sec, &rg.ownerID,
			&rg.g.GranteeID, &rg.g.GranteeName, &rg.g.Purpose, &ad, &rg.g.WatermarkText,
			&rg.g.ExpiresAt, &rg.g.RevokedAt, &rg.g.RevokedBy, &rg.g.GrantedBy, &rg.g.GrantedByName, &rg.g.CreatedAt) == nil {
			rg.g.AllowDownload = ad == 1
			rg.g.IsActive = rg.g.RevokedAt == "" && rg.g.ExpiresAt > now
			rawList = append(rawList, rg)
		}
	}
	rows.Close()
	out := []model.AccessGrant{}
	for _, rg := range rawList {
		if !s.CanViewDoc(user, sc, rg.fondID, rg.sec, rg.ownerID, rg.g.DocumentID) && rg.g.GranteeID != user.ID {
			continue
		}
		out = append(out, rg.g)
	}
	return out, nil
}

// External Share Grants (STRICTLY prohibits confidential & secret documents!)

type CreateShareInput struct {
	DocumentID    string `json:"document_id"`
	RevisionID    string `json:"revision_id"`
	Label         string `json:"label"`
	AllowEmbed    bool   `json:"allow_embed"`
	WatermarkText string `json:"watermark_text"`
	Passcode      string `json:"passcode"`
	MaxUses       int    `json:"max_uses"`
	ExpireHours   int    `json:"expire_hours"`
}

func (s *Service) CreateShareGrant(user *model.User, in CreateShareInput) (*model.ShareGrant, error) {
	sc := s.ResolveScope(user)
	det, err := s.GetDocumentDetail(user, in.DocumentID)
	if err != nil {
		return nil, err
	}
	if !s.CanEditDoc(user, sc, det.Document.FondID, det.Document.OwnerID) {
		return nil, NewAppError(403, "forbidden", "Insufficient permission to create external share")
	}

	// CRITICAL PRD BLOCKING RULE: Confidential & Secret documents CANNOT be shared externally!
	if model.SecurityRank(det.Document.SecurityLevel) >= model.SecurityRank(model.SecurityConfidential) {
		return nil, NewAppError(403, "classified_share_forbidden", "Confidential and secret documents are strictly prohibited from external sharing")
	}

	revID := in.RevisionID
	if revID == "" {
		revID = det.Document.CurrentRevisionID
	}
	rawToken := "pl_" + randomHex(18)
	tokenHash := sha256Hex([]byte(rawToken))
	shortCode := strings.ToUpper(randomHex(4))
	passHash := ""
	if p := strings.TrimSpace(in.Passcode); p != "" {
		passHash = sha256Hex([]byte("pl_pass:" + p))
	}
	now := time.Now().UTC()
	hrs := in.ExpireHours
	if hrs <= 0 || hrs > 24*90 {
		hrs = 72
	}
	exp := now.Add(time.Duration(hrs) * time.Hour).Format(time.RFC3339)
	wm := strings.TrimSpace(in.WatermarkText)
	if wm == "" {
		lbl := strings.TrimSpace(in.Label)
		if lbl == "" {
			lbl = "外部查验副本"
		}
		wm = fmt.Sprintf("%s · %s · 禁止转作他用", lbl, now.Format("2006-01-02"))
	}
	ae := 0
	if in.AllowEmbed {
		ae = 1
	}
	id := newID("share")
	nowStr := now.Format(time.RFC3339)

	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(
		`INSERT INTO share_grants(id, document_id, revision_id, token_hash, short_code, label, allow_embed, watermark_text, passcode_hash, max_uses, used_count, expires_at, created_by, created_by_name, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
		id, det.Document.ID, revID, tokenHash, shortCode, strings.TrimSpace(in.Label), ae, wm, passHash, in.MaxUses, exp, user.ID, user.Nickname, nowStr,
	); err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "share_grant.create", "document", det.Document.ID, det.Document.DocNo, "", fmt.Sprintf("embed=%v expires=%s", in.AllowEmbed, exp), in.Label, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &model.ShareGrant{
		ID:            id,
		DocumentID:    det.Document.ID,
		RevisionID:    revID,
		DocNo:         det.Document.DocNo,
		DocTitle:      det.Document.Title,
		SecurityLevel: det.Document.SecurityLevel,
		ShortCode:     shortCode,
		ShareToken:    rawToken,
		Label:         strings.TrimSpace(in.Label),
		AllowEmbed:    in.AllowEmbed,
		WatermarkText: wm,
		HasPasscode:   passHash != "",
		MaxUses:       in.MaxUses,
		UsedCount:     0,
		ExpiresAt:     exp,
		IsActive:      true,
		CreatedBy:     user.ID,
		CreatedByName: user.Nickname,
		CreatedAt:     nowStr,
	}, nil
}

func (s *Service) RevokeShareGrant(user *model.User, shareID string) error {
	sc := s.ResolveScope(user)
	var docID, fondID, docNo string
	var ownerID, createdBy int64
	err := s.Store.DB.QueryRow(
		`SELECT sg.document_id, sg.created_by, d.fond_id, d.owner_id, d.doc_no
		 FROM share_grants sg JOIN documents d ON d.id = sg.document_id WHERE sg.id = ?`,
		shareID,
	).Scan(&docID, &createdBy, &fondID, &ownerID, &docNo)
	if errors.Is(err, sql.ErrNoRows) {
		return NewAppError(404, "not_found", "Share link not found")
	}
	if err != nil {
		return err
	}
	if !s.CanEditDoc(user, sc, fondID, ownerID) && createdBy != user.ID {
		return NewAppError(403, "forbidden", "Insufficient permission to revoke share")
	}
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`UPDATE share_grants SET revoked_at = ? WHERE id = ?`, nowUTC(), shareID)
	if err != nil {
		return err
	}
	s.RecordAudit(tx, user, "share_grant.revoke", "document", docID, docNo, "active", "revoked", "external share revoked", "ui", "")
	return tx.Commit()
}

type PublicShareView struct {
	NeedsPasscode bool             `json:"needs_passcode"`
	Label         string           `json:"label"`
	AllowEmbed    bool             `json:"allow_embed"`
	WatermarkText string           `json:"watermark_text"`
	ExpiresAt     string           `json:"expires_at"`
	Document      *PublicDocProj   `json:"document,omitempty"`
	Pages         []PublicPageProj `json:"pages,omitempty"`
}

type PublicDocProj struct {
	DocNo       string `json:"doc_no"`
	Title       string `json:"title"`
	Category    string `json:"category"`
	CertNo      string `json:"cert_no"`
	Issuer      string `json:"issuer"`
	LegalEntity string `json:"legal_entity"`
	IssueDate   string `json:"issue_date"`
	ExpiryDate  string `json:"expiry_date"`
	IsPermanent bool   `json:"is_permanent"`
	Status      string `json:"status"`
}

type PublicPageProj struct {
	PageNo      int    `json:"page_no"`
	Source      string `json:"source"`
	TextContent string `json:"text_content"`
}

// ResolvePublicShare validates an external share token or short code without leaking internal IDs or reason for unavailability.
func (s *Service) ResolvePublicShare(tokenOrCode, passcode string, isEmbed bool) (*PublicShareView, error) {
	neutralErr := NewAppError(404, "share_unavailable", "This share link is invalid, expired, or has been revoked")
	raw := strings.TrimSpace(tokenOrCode)
	if raw == "" {
		return nil, neutralErr
	}
	tHash := sha256Hex([]byte(raw))

	var sgID, docID, revID, label, wm, passHash, exp, revAt, sec string
	var allowEmbed, maxUses, usedCnt int
	err := s.Store.DB.QueryRow(
		`SELECT sg.id, sg.document_id, sg.revision_id, sg.label, sg.allow_embed, sg.watermark_text,
		        sg.passcode_hash, sg.max_uses, sg.used_count, sg.expires_at, sg.revoked_at, d.security_level
		 FROM share_grants sg JOIN documents d ON d.id = sg.document_id
		 WHERE sg.token_hash = ? OR UPPER(sg.short_code) = UPPER(?) LIMIT 1`,
		tHash, raw,
	).Scan(&sgID, &docID, &revID, &label, &allowEmbed, &wm, &passHash, &maxUses, &usedCnt, &exp, &revAt, &sec)
	if err != nil {
		return nil, neutralErr
	}
	now := nowUTC()
	if revAt != "" || exp <= now || (maxUses > 0 && usedCnt >= maxUses) {
		return nil, neutralErr
	}
	// Defense in depth: if document security level was later upgraded to confidential/secret, block immediately!
	if model.SecurityRank(sec) >= model.SecurityRank(model.SecurityConfidential) {
		return nil, neutralErr
	}
	if isEmbed && allowEmbed == 0 {
		return nil, NewAppError(403, "embed_disabled", "Embedding is not permitted for this share copy")
	}
	if passHash != "" {
		if strings.TrimSpace(passcode) == "" {
			return &PublicShareView{
				NeedsPasscode: true,
				Label:         label,
				AllowEmbed:    allowEmbed == 1,
				ExpiresAt:     exp,
			}, nil
		}
		if sha256Hex([]byte("pl_pass:"+strings.TrimSpace(passcode))) != passHash {
			return nil, NewAppError(403, "invalid_passcode", "Incorrect verification passcode")
		}
	}

	_, _ = s.Store.DB.Exec(`UPDATE share_grants SET used_count = used_count + 1 WHERE id = ?`, sgID)

	var proj PublicDocProj
	var isPerm int
	_ = s.Store.DB.QueryRow(
		`SELECT doc_no, title, category, cert_no, issuer, legal_entity, issue_date, expiry_date, is_permanent, status
		 FROM documents WHERE id = ?`,
		docID,
	).Scan(&proj.DocNo, &proj.Title, &proj.Category, &proj.CertNo, &proj.Issuer, &proj.LegalEntity, &proj.IssueDate, &proj.ExpiryDate, &isPerm, &proj.Status)
	proj.IsPermanent = isPerm == 1

	pages := []PublicPageProj{}
	if pRows, pErr := s.Store.DB.Query(
		`SELECT page_no, source, text_content FROM page_text WHERE revision_id = ? ORDER BY page_no ASC`,
		revID,
	); pErr == nil {
		defer pRows.Close()
		for pRows.Next() {
			var p PublicPageProj
			if pRows.Scan(&p.PageNo, &p.Source, &p.TextContent) == nil {
				pages = append(pages, p)
			}
		}
	}

	return &PublicShareView{
		NeedsPasscode: false,
		Label:         label,
		AllowEmbed:    allowEmbed == 1,
		WatermarkText: wm,
		ExpiresAt:     exp,
		Document:      &proj,
		Pages:         pages,
	}, nil
}

// Retention Holds & Dual-Approval Archival Destruction

type CreateHoldInput struct {
	Reason    string `json:"reason"`
	HoldUntil string `json:"hold_until"`
}

func (s *Service) CreateRetentionHold(user *model.User, docID string, in CreateHoldInput) (*model.RetentionHold, error) {
	sc := s.ResolveScope(user)
	det, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return nil, err
	}
	if !sc.IsAdmin && !sc.IsArchivist {
		return nil, NewAppError(403, "forbidden", "Only administrators or archivists can place retention holds")
	}
	if strings.TrimSpace(in.Reason) == "" {
		return nil, NewAppError(422, "invalid_request", "Hold reason is required")
	}
	id := newID("hold")
	now := nowUTC()
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(
		`INSERT INTO retention_holds(id, document_id, reason, hold_until, status, created_by, created_by_name, created_at)
		 VALUES(?, ?, ?, ?, 'active', ?, ?, ?)`,
		id, docID, strings.TrimSpace(in.Reason), strings.TrimSpace(in.HoldUntil), user.ID, user.Nickname, now,
	); err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "retention_hold.create", "document", docID, det.Document.DocNo, "", "active", in.Reason, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.RetentionHold{
		ID:            id,
		DocumentID:    docID,
		DocNo:         det.Document.DocNo,
		DocTitle:      det.Document.Title,
		Reason:        strings.TrimSpace(in.Reason),
		HoldUntil:     strings.TrimSpace(in.HoldUntil),
		Status:        "active",
		CreatedBy:     user.ID,
		CreatedByName: user.Nickname,
		CreatedAt:     now,
	}, nil
}

func (s *Service) ReleaseRetentionHold(user *model.User, holdID, reason string) error {
	sc := s.ResolveScope(user)
	if !sc.IsAdmin && !sc.IsArchivist {
		return NewAppError(403, "forbidden", "Only administrators or archivists can release retention holds")
	}
	var docID, status string
	err := s.Store.DB.QueryRow(`SELECT document_id, status FROM retention_holds WHERE id = ?`, holdID).Scan(&docID, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return NewAppError(404, "not_found", "Retention hold not found")
	}
	if err != nil {
		return err
	}
	if status != "active" {
		return NewAppError(409, "conflict", "Retention hold is already released")
	}
	now := nowUTC()
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE retention_holds SET status='released', released_by=?, released_at=? WHERE id=?`, user.ID, now, holdID); err != nil {
		return err
	}
	s.RecordAudit(tx, user, "retention_hold.release", "document", docID, holdID, "active", "released", reason, "ui", "")
	return tx.Commit()
}

type DestroyDocInput struct {
	ApproverID   int64  `json:"approver_id"`
	ApproverName string `json:"approver_name"`
	Reason       string `json:"reason"`
}

// DestroyDocument archives a document and marks its physical original destroyed.
// CRITICAL PRD BLOCKING RULES:
// 1. Any active retention hold MUST block destruction (409 retention_hold_active).
// 2. Requires independent approval (approver_id > 0 && approver_id != caller) and no active physical loan.
func (s *Service) DestroyDocument(user *model.User, docID string, in DestroyDocInput) error {
	sc := s.ResolveScope(user)
	if !sc.IsAdmin && !sc.IsArchivist {
		return NewAppError(403, "forbidden", "Only administrators or archivists can execute destruction")
	}
	det, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return err
	}
	if strings.TrimSpace(in.Reason) == "" {
		return NewAppError(422, "invalid_request", "Destruction reason is required")
	}
	// Block if ANY active retention hold exists!
	var activeHolds int
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM retention_holds WHERE document_id = ? AND status = 'active'`, docID).Scan(&activeHolds)
	if activeHolds > 0 {
		return NewAppError(409, "retention_hold_active", "Document is under an active retention hold and cannot be destroyed")
	}
	// Block if any physical original is currently checked out
	var outCount int
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM custody WHERE document_id = ? AND status IN ('checked_out','pending_inspect')`, docID).Scan(&outCount)
	if outCount > 0 {
		return NewAppError(409, "physical_checked_out", "Physical original is currently checked out; return it before destruction")
	}
	// Independent approval required
	if in.ApproverID <= 0 || in.ApproverID == user.ID {
		return NewAppError(403, "independent_approval_required", "Destruction requires an independent approver different from the operator")
	}

	now := nowUTC()
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE documents SET status='archived', version=version+1, updated_at=? WHERE id=?`, now, docID); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE custody SET status='destroyed', destroyed_approved_by=?, destroyed_at=?, notes=?, version=version+1, updated_at=? WHERE document_id=?`,
		in.ApproverID, now, in.Reason, now, docID); err != nil {
		return err
	}
	// Revoke any active external shares & purge postings
	_, _ = tx.Exec(`UPDATE share_grants SET revoked_at=? WHERE document_id=? AND revoked_at=''`, now, docID)
	_, _ = tx.Exec(`DELETE FROM postings WHERE document_id=?`, docID)
	s.RecordAudit(tx, user, "document.destroy", "document", docID, det.Document.DocNo, det.Document.Status, "destroyed", fmt.Sprintf("approver=%d (%s): %s", in.ApproverID, in.ApproverName, in.Reason), "ui", "")
	return tx.Commit()
}

// Qualification Bundles (Preview, Create, and Live Re-Authorized ZIP Download)

type BundlePreviewInput struct {
	Name        string   `json:"name"`
	FondID      string   `json:"fond_id"`
	Categories  []string `json:"categories"`
	DocumentIDs []string `json:"document_ids"`
}

func (s *Service) PreviewBundle(user *model.User, in BundlePreviewInput) (*model.Bundle, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return nil, NewAppError(403, "forbidden", "Auditors cannot preview qualification bundles")
	}

	docs, _, err := s.ListDocuments(user, DocumentFilter{
		FondID:   in.FondID,
		Page:     1,
		PageSize: 500,
	})
	if err != nil {
		return nil, err
	}

	var items []model.BundleItem
	fileCnt, missingCnt, expiredCnt := 0, 0, 0

	pickDocItem := func(reqLabel string, d *model.Document) model.BundleItem {
		if d == nil {
			missingCnt++
			return model.BundleItem{Requirement: reqLabel, Status: "missing"}
		}
		canDL := s.CanDownloadDoc(user, sc, d.FondID, d.SecurityLevel, d.OwnerID, d.ID)
		if !canDL {
			missingCnt++
			return model.BundleItem{
				Requirement: reqLabel,
				DocumentID:  d.ID,
				DocNo:       d.DocNo,
				Title:       d.Title,
				Status:      "unauthorized",
			}
		}
		item := model.BundleItem{
			Requirement: reqLabel,
			DocumentID:  d.ID,
			RevisionID:  d.CurrentRevisionID,
			DocNo:       d.DocNo,
			Title:       d.Title,
			CertNo:      d.CertNo,
			Category:    d.Category,
			ExpiryDate:  d.ExpiryDate,
			IsPermanent: d.IsPermanent,
			Status:      "ok",
		}
		if d.Status == model.DocStatusExpired || (d.DaysUntilExpiry != nil && *d.DaysUntilExpiry < 0) {
			item.Status = "expired"
			expiredCnt++
		}
		// Find latest file for current revision
		_ = s.Store.DB.QueryRow(
			`SELECT id, orig_name, sha256 FROM files WHERE document_id = ? AND revision_id = ? ORDER BY is_merged_archive DESC, created_at DESC LIMIT 1`,
			d.ID, d.CurrentRevisionID,
		).Scan(&item.FileID, &item.FileName, &item.SHA256)
		if item.FileID == "" {
			// Fallback to any file on document
			_ = s.Store.DB.QueryRow(
				`SELECT id, orig_name, sha256 FROM files WHERE document_id = ? ORDER BY created_at DESC LIMIT 1`,
				d.ID,
			).Scan(&item.FileID, &item.FileName, &item.SHA256)
		}
		if item.Status == "ok" && item.FileID != "" {
			fileCnt++
		}
		return item
	}

	if len(in.DocumentIDs) > 0 {
		byID := make(map[string]model.Document, len(docs))
		for _, d := range docs {
			byID[d.ID] = d
		}
		for _, id := range in.DocumentIDs {
			if d, ok := byID[id]; ok {
				items = append(items, pickDocItem(d.Title, &d))
			} else {
				items = append(items, pickDocItem(id, nil))
			}
		}
	} else {
		cats := in.Categories
		if len(cats) == 0 {
			cats = []string{"business_license", "iso_cert", "industry_license"}
		}
		for _, cat := range cats {
			var best *model.Document
			for i := range docs {
				d := &docs[i]
				if d.Category != cat {
					continue
				}
				if d.Status == model.DocStatusActive {
					if best == nil || best.Status != model.DocStatusActive || d.UpdatedAt > best.UpdatedAt {
						best = d
					}
				} else if best == nil && d.Status == model.DocStatusExpired {
					best = d
				}
			}
			items = append(items, pickDocItem(cat, best))
		}
	}

	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = "资质清单打包预览"
	}
	var fondName string
	if in.FondID != "" {
		_ = s.Store.DB.QueryRow(`SELECT name FROM fonds WHERE id = ?`, in.FondID).Scan(&fondName)
	}
	checklist := in.Categories
	if len(checklist) == 0 {
		checklist = in.DocumentIDs
	}

	return &model.Bundle{
		Name:          name,
		FondID:        in.FondID,
		FondName:      fondName,
		Checklist:     nonNilStrings(checklist),
		Items:         items,
		FileCount:     fileCnt,
		MissingCount:  missingCnt,
		ExpiredCount:  expiredCnt,
		Status:        "preview",
		CreatedBy:     user.ID,
		CreatedByName: user.Nickname,
		CreatedAt:     nowUTC(),
	}, nil
}

func (s *Service) CreateBundle(user *model.User, in BundlePreviewInput) (*model.Bundle, error) {
	prev, err := s.PreviewBundle(user, in)
	if err != nil {
		return nil, err
	}
	if len(prev.Items) == 0 {
		return nil, NewAppError(422, "invalid_request", "Bundle checklist cannot be empty")
	}

	var cnt int
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM bundles`).Scan(&cnt)
	id := newID("bnd")
	bndNo := fmt.Sprintf("BND-%s-%04d", time.Now().UTC().Format("2006"), cnt+1)
	now := nowUTC()
	clJSON, _ := json.Marshal(prev.Checklist)
	itemsJSON, _ := json.Marshal(prev.Items)

	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(
		`INSERT INTO bundles(id, bundle_no, name, fond_id, checklist_json, items_json, file_count, missing_count, expired_count, status, created_by, created_by_name, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?)`,
		id, bndNo, prev.Name, prev.FondID, string(clJSON), string(itemsJSON), prev.FileCount, prev.MissingCount, prev.ExpiredCount, user.ID, user.Nickname, now,
	); err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "bundle.create", "bundle", id, bndNo+" "+prev.Name, "", fmt.Sprintf("files=%d,missing=%d,expired=%d", prev.FileCount, prev.MissingCount, prev.ExpiredCount), "qualification bundle created", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	prev.ID = id
	prev.BundleNo = bndNo
	prev.Status = "ready"
	prev.CreatedAt = now
	return prev, nil
}

func (s *Service) ListBundles(user *model.User) ([]model.Bundle, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return []model.Bundle{}, nil
	}
	rows, err := s.Store.DB.Query(
		`SELECT b.id, b.bundle_no, b.name, b.fond_id, COALESCE(f.name,''), b.checklist_json, b.items_json,
		        b.file_count, b.missing_count, b.expired_count, b.status, b.created_by, b.created_by_name, b.created_at
		 FROM bundles b LEFT JOIN fonds f ON f.id = b.fond_id
		 ORDER BY b.created_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Bundle{}
	for rows.Next() {
		var b model.Bundle
		var clJSON, itemsJSON string
		if rows.Scan(&b.ID, &b.BundleNo, &b.Name, &b.FondID, &b.FondName, &clJSON, &itemsJSON,
			&b.FileCount, &b.MissingCount, &b.ExpiredCount, &b.Status, &b.CreatedBy, &b.CreatedByName, &b.CreatedAt) == nil {
			if !sc.IsAdmin && !sc.IsArchivist && b.CreatedBy != user.ID {
				continue
			}
			_ = json.Unmarshal([]byte(clJSON), &b.Checklist)
			_ = json.Unmarshal([]byte(itemsJSON), &b.Items)
			out = append(out, b)
		}
	}
	return out, nil
}

// BuildBundleZIP constructs a ZIP archive with manifest & SHA256SUMS.
// CRITICAL PRD BLOCKING RULE ("打包后撤权下载即时失败"):
// Every single document included in the bundle is re-authorized LIVE via CanDownloadDoc on EVERY download.
// If any included document's access_grant or role permission was revoked after the bundle was created,
// the download IMMEDIATELY fails with 403 Forbidden!
func (s *Service) BuildBundleZIP(user *model.User, bundleID string) (string, []byte, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return "", nil, NewAppError(403, "forbidden", "Auditors cannot download bundles")
	}

	var bndNo, name, itemsJSON string
	err := s.Store.DB.QueryRow(`SELECT bundle_no, name, items_json FROM bundles WHERE id = ?`, bundleID).Scan(&bndNo, &name, &itemsJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil, NewAppError(404, "not_found", "Bundle not found")
	}
	if err != nil {
		return "", nil, err
	}

	var items []model.BundleItem
	if err := json.Unmarshal([]byte(itemsJSON), &items); err != nil {
		return "", nil, err
	}

	// LIVE RE-AUTHORIZATION CHECK across EVERY document in the bundle!
	for _, it := range items {
		if it.DocumentID == "" {
			continue
		}
		var fondID, sec string
		var ownerID int64
		dErr := s.Store.DB.QueryRow(`SELECT fond_id, security_level, owner_id FROM documents WHERE id = ?`, it.DocumentID).Scan(&fondID, &sec, &ownerID)
		if dErr != nil {
			return "", nil, NewAppError(403, "access_revoked", "One or more documents in this bundle are no longer available")
		}
		if !s.CanDownloadDoc(user, sc, fondID, sec, ownerID, it.DocumentID) {
			s.RecordAudit(nil, user, "bundle.download_denied", "bundle", bundleID, bndNo, "", "403_revoked", fmt.Sprintf("live re-auth failed for document %s", it.DocumentID), "ui", "")
			return "", nil, NewAppError(403, "access_revoked", fmt.Sprintf("Download authorization for document %s has been revoked or expired", it.DocNo))
		}
	}

	var zipBuf bytes.Buffer
	zw := zip.NewWriter(&zipBuf)

	var manifestBuf bytes.Buffer
	manifestBuf.Write([]byte{0xEF, 0xBB, 0xBF})
	cw := csv.NewWriter(&manifestBuf)
	_ = cw.Write([]string{"requirement", "doc_no", "title", "cert_no", "expiry_date", "status", "file_name", "sha256"})

	var sumsBuf strings.Builder
	usedNames := make(map[string]int)

	for _, it := range items {
		zipFileName := ""
		actualSHA := it.SHA256
		if it.FileID != "" && it.Status == "ok" {
			var storageKey, origName string
			if s.Store.DB.QueryRow(`SELECT storage_key, orig_name, sha256 FROM files WHERE id = ?`, it.FileID).Scan(&storageKey, &origName, &actualSHA) == nil {
				raw, readErr := os.ReadFile(filepath.Join(s.Cfg.FilesDir, filepath.Base(storageKey)))
				if readErr == nil {
					cleanName := filepath.Base(origName)
					if usedNames[cleanName] > 0 {
						ext := filepath.Ext(cleanName)
						base := strings.TrimSuffix(cleanName, ext)
						cleanName = fmt.Sprintf("%s_%d%s", base, usedNames[cleanName], ext)
					}
					usedNames[filepath.Base(origName)]++
					zipFileName = "files/" + cleanName
					if fw, wErr := zw.Create(zipFileName); wErr == nil {
						_, _ = fw.Write(raw)
					}
					actualSHA = sha256Hex(raw)
					fmt.Fprintf(&sumsBuf, "%s  %s\n", actualSHA, zipFileName)
				}
			}
		}
		_ = cw.Write([]string{
			csvFormulaSafe(it.Requirement),
			csvFormulaSafe(it.DocNo),
			csvFormulaSafe(it.Title),
			csvFormulaSafe(it.CertNo),
			it.ExpiryDate,
			it.Status,
			zipFileName,
			actualSHA,
		})
	}
	cw.Flush()

	if mf, err := zw.Create("manifest.csv"); err == nil {
		_, _ = mf.Write(manifestBuf.Bytes())
	}
	if sf, err := zw.Create("SHA256SUMS.txt"); err == nil {
		_, _ = sf.Write([]byte(sumsBuf.String()))
	}
	if err := zw.Close(); err != nil {
		return "", nil, err
	}

	s.RecordAudit(nil, user, "bundle.download", "bundle", bundleID, bndNo+" "+name, "", fmt.Sprintf("bytes=%d", zipBuf.Len()), "live re-authorized ZIP bundle download", "ui", "")
	return bndNo + ".zip", zipBuf.Bytes(), nil
}
