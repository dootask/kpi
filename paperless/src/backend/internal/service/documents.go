package service

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/paperless/internal/index"
	"github.com/dootask/paperless/internal/model"
)

type DocumentFilter struct {
	Query         string
	Status        string
	FondID        string
	Category      string
	SecurityLevel string
	ExpiryBucket  string // expired, 7d, 30d, 60d, permanent
	OCRStatus     string // none, partial, complete
	CabinetCode   string
	Tags          []string
	TagMode       string // and | or
	Sort          string
	Page          int
	PageSize      int
}

func computeDaysUntilExpiry(expiryDate string, isPerm bool) *int {
	if isPerm || strings.TrimSpace(expiryDate) == "" {
		return nil
	}
	t, err := time.Parse("2006-01-02", strings.TrimSpace(expiryDate))
	if err != nil {
		return nil
	}
	now := time.Now().UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	days := int(t.Sub(today).Hours() / 24)
	return &days
}

func (s *Service) hydrateDocument(d *model.Document) {
	d.DaysUntilExpiry = computeDaysUntilExpiry(d.ExpiryDate, d.IsPermanent)
	if d.Tags == nil {
		d.Tags = []string{}
	}
	// Load current revision page coverage
	if d.CurrentRevisionID != "" {
		_ = s.Store.DB.QueryRow(
			`SELECT total_pages, indexed_pages, ocr_status, renewal_task_id FROM revisions WHERE id = ?`,
			d.CurrentRevisionID,
		).Scan(&d.TotalPages, &d.IndexedPages, &d.OCRStatus, &d.RenewalTaskID)
	}
	if d.OCRStatus == "" {
		d.OCRStatus = "none"
	}
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM revisions WHERE document_id = ?`, d.ID).Scan(&d.RevisionCount)
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM retention_holds WHERE document_id = ? AND status = 'active'`, d.ID).Scan(&d.ActiveHoldCount)

	// Load latest custody & active loan summary
	var custStatus, curLoanID string
	err := s.Store.DB.QueryRow(
		`SELECT status, current_loan_id FROM custody WHERE document_id = ? ORDER BY CASE WHEN status = 'checked_out' THEN 0 ELSE 1 END, updated_at DESC LIMIT 1`,
		d.ID,
	).Scan(&custStatus, &curLoanID)
	if err == nil {
		d.CustodyStatus = custStatus
		if curLoanID != "" {
			d.ActiveLoanID = curLoanID
			_ = s.Store.DB.QueryRow(`SELECT borrower_name FROM loans WHERE id = ?`, curLoanID).Scan(&d.ActiveBorrower)
		}
	} else {
		d.CustodyStatus = model.CustodyInCabinet
	}
}

func (s *Service) ListDocuments(user *model.User, f DocumentFilter) ([]model.Document, int, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return []model.Document{}, 0, nil
	}

	rows, err := s.Store.DB.Query(
		`SELECT d.id, d.doc_no, d.fond_id, COALESCE(fn.name,''), d.template_id, d.title, d.category, d.cert_no, d.issuer,
		        d.legal_entity, d.owner_id, d.owner_name, d.owner_avatar, d.security_level, d.status,
		        d.issue_date, d.expiry_date, d.is_permanent, d.cabinet_code, d.folder_no, d.current_revision_id,
		        d.tags_json, d.notes, d.version, d.created_by, d.created_at, d.updated_at
		 FROM documents d
		 LEFT JOIN fonds fn ON fn.id = d.fond_id
		 ORDER BY d.updated_at DESC`,
	)
	if err != nil {
		return nil, 0, err
	}
	var rawDocs []model.Document
	for rows.Next() {
		var d model.Document
		var isPerm int
		var tagsJSON string
		if err := rows.Scan(
			&d.ID, &d.DocNo, &d.FondID, &d.FondName, &d.TemplateID, &d.Title, &d.Category, &d.CertNo, &d.Issuer,
			&d.LegalEntity, &d.OwnerID, &d.OwnerName, &d.OwnerAvatar, &d.SecurityLevel, &d.Status,
			&d.IssueDate, &d.ExpiryDate, &isPerm, &d.CabinetCode, &d.FolderNo, &d.CurrentRevisionID,
			&tagsJSON, &d.Notes, &d.Version, &d.CreatedBy, &d.CreatedAt, &d.UpdatedAt,
		); err != nil {
			continue
		}
		d.IsPermanent = isPerm == 1
		_ = json.Unmarshal([]byte(tagsJSON), &d.Tags)
		rawDocs = append(rawDocs, d)
	}
	rows.Close()

	qLower := strings.ToLower(strings.TrimSpace(f.Query))
	var matched []model.Document

	for _, d := range rawDocs {
		// STRICT scope & security clearance check BEFORE counting or filtering!
		if !s.CanViewDoc(user, sc, d.FondID, d.SecurityLevel, d.OwnerID, d.ID) {
			continue
		}

		s.hydrateDocument(&d)

		if f.Status != "" && f.Status != "all" && d.Status != f.Status {
			continue
		}
		if f.FondID != "" && f.FondID != "all" && d.FondID != f.FondID {
			continue
		}
		if f.Category != "" && f.Category != "all" && d.Category != f.Category {
			continue
		}
		if f.SecurityLevel != "" && f.SecurityLevel != "all" && d.SecurityLevel != f.SecurityLevel {
			continue
		}
		if f.OCRStatus != "" && f.OCRStatus != "all" && d.OCRStatus != f.OCRStatus {
			continue
		}
		if f.CabinetCode != "" && !strings.Contains(strings.ToLower(d.CabinetCode+" "+d.FolderNo), strings.ToLower(f.CabinetCode)) {
			continue
		}
		if f.ExpiryBucket != "" && f.ExpiryBucket != "all" {
			if !matchesExpiryBucket(d, f.ExpiryBucket) {
				continue
			}
		}
		if len(f.Tags) > 0 {
			if !matchesTags(d.Tags, f.Tags, f.TagMode) {
				continue
			}
		}
		if qLower != "" {
			hay := strings.ToLower(strings.Join([]string{d.DocNo, d.Title, d.CertNo, d.Issuer, d.LegalEntity, d.CabinetCode, d.FolderNo, d.OwnerName, strings.Join(d.Tags, " ")}, " "))
			if !strings.Contains(hay, qLower) {
				continue
			}
		}
		matched = append(matched, d)
	}

	// Sort
	switch f.Sort {
	case "expiry_asc":
		slices.SortFunc(matched, func(a, b model.Document) int {
			if a.IsPermanent && !b.IsPermanent {
				return 1
			}
			if !a.IsPermanent && b.IsPermanent {
				return -1
			}
			if a.ExpiryDate == "" && b.ExpiryDate != "" {
				return 1
			}
			if a.ExpiryDate != "" && b.ExpiryDate == "" {
				return -1
			}
			return strings.Compare(a.ExpiryDate, b.ExpiryDate)
		})
	case "doc_no":
		slices.SortFunc(matched, func(a, b model.Document) int {
			return strings.Compare(a.DocNo, b.DocNo)
		})
	case "ocr_asc":
		slices.SortFunc(matched, func(a, b model.Document) int {
			if a.IndexedPages != b.IndexedPages {
				return a.IndexedPages - b.IndexedPages
			}
			return strings.Compare(a.DocNo, b.DocNo)
		})
	}

	total := len(matched)
	if f.Page < 1 {
		f.Page = 1
	}
	if f.PageSize <= 0 || f.PageSize > 200 {
		f.PageSize = 50
	}
	start := (f.Page - 1) * f.PageSize
	if start >= total {
		return []model.Document{}, total, nil
	}
	end := start + f.PageSize
	if end > total {
		end = total
	}
	return matched[start:end], total, nil
}

func matchesExpiryBucket(d model.Document, bucket string) bool {
	switch bucket {
	case "permanent":
		return d.IsPermanent
	case "expired":
		return d.Status == model.DocStatusExpired || (d.DaysUntilExpiry != nil && *d.DaysUntilExpiry < 0)
	case "7d":
		return d.DaysUntilExpiry != nil && *d.DaysUntilExpiry >= 0 && *d.DaysUntilExpiry <= 7
	case "30d":
		return d.DaysUntilExpiry != nil && *d.DaysUntilExpiry >= 0 && *d.DaysUntilExpiry <= 30
	case "60d":
		return d.DaysUntilExpiry != nil && *d.DaysUntilExpiry >= 0 && *d.DaysUntilExpiry <= 60
	default:
		return true
	}
}

func matchesTags(docTags, wantTags []string, mode string) bool {
	if len(wantTags) == 0 {
		return true
	}
	if strings.EqualFold(mode, "or") {
		for _, wt := range wantTags {
			if slices.Contains(docTags, wt) {
				return true
			}
		}
		return false
	}
	// Default: AND intersection
	for _, wt := range wantTags {
		if !slices.Contains(docTags, wt) {
			return false
		}
	}
	return true
}

// SearchAuthorizedDocs searches across authorized documents only.
// Strictly scopes candidates BEFORE counting or generating snippets, and separates metadata hits from full-text page hits (never treats filenames as full-text).
// When metadataOnly is true (e.g. AI OpenAPI consumer), page body snippets are omitted.
func (s *Service) SearchAuthorizedDocs(user *model.User, query string, f DocumentFilter, metadataOnly bool) ([]model.SearchHit, int, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return []model.SearchHit{}, 0, nil
	}
	q := strings.TrimSpace(query)
	if q == "" {
		// Fall back to regular filtered listing wrapped as SearchHit
		docs, total, err := s.ListDocuments(user, f)
		if err != nil {
			return nil, 0, err
		}
		hits := make([]model.SearchHit, 0, len(docs))
		for _, d := range docs {
			hits = append(hits, model.SearchHit{
				Document:      d,
				MatchType:     "metadata",
				MatchedFields: []string{},
				PageMatches:   []model.PageMatch{},
			})
		}
		return hits, total, nil
	}

	// Step 1: Load ONLY authorized documents matching structural filters (scope-first!)
	fNoQ := f
	fNoQ.Query = ""
	fNoQ.Page = 1
	fNoQ.PageSize = 200
	authDocs, _, err := s.ListDocuments(user, fNoQ)
	if err != nil {
		return nil, 0, err
	}
	if len(authDocs) == 0 {
		return []model.SearchHit{}, 0, nil
	}

	authMap := make(map[string]model.Document, len(authDocs))
	authDocIDs := make([]string, 0, len(authDocs))
	for _, d := range authDocs {
		authMap[d.ID] = d
		authDocIDs = append(authDocIDs, d.ID)
	}

	qLower := strings.ToLower(q)
	tokens := index.QueryTokens(q)

	// Step 2: Query postings index restricted to authorized document IDs
	pageHitMap := make(map[string][]model.PageMatch)
	if len(tokens) > 0 {
		tokPh := strings.Repeat("?,", len(tokens))
		tokPh = tokPh[:len(tokPh)-1]
		docPh := strings.Repeat("?,", len(authDocIDs))
		docPh = docPh[:len(docPh)-1]

		args := make([]any, 0, len(tokens)+len(authDocIDs)+1)
		for _, t := range tokens {
			args = append(args, t)
		}
		for _, id := range authDocIDs {
			args = append(args, id)
		}
		args = append(args, len(tokens))

		sqlQ := fmt.Sprintf(
			`SELECT p.document_id, p.revision_id, p.page_no, pt.source, pt.text_content
			 FROM postings p
			 JOIN documents d ON d.id = p.document_id AND d.current_revision_id = p.revision_id
			 JOIN page_text pt ON pt.revision_id = p.revision_id AND pt.page_no = p.page_no
			 WHERE p.token IN (%s) AND p.document_id IN (%s)
			 GROUP BY p.document_id, p.revision_id, p.page_no
			 HAVING COUNT(DISTINCT p.token) = ?
			 ORDER BY SUM(p.freq) DESC, p.page_no ASC`,
			tokPh, docPh,
		)
		if pRows, pErr := s.Store.DB.Query(sqlQ, args...); pErr == nil {
			defer pRows.Close()
			for pRows.Next() {
				var docID, revID, src, content string
				var pageNo int
				if pRows.Scan(&docID, &revID, &pageNo, &src, &content) == nil {
					if strings.TrimSpace(content) == "" {
						continue
					}
					snippet := ""
					if !metadataOnly {
						snippet = index.BuildSnippet(content, q, 140)
					}
					pageHitMap[docID] = append(pageHitMap[docID], model.PageMatch{
						PageNo:  pageNo,
						Source:  src,
						Snippet: snippet,
					})
				}
			}
		}
	}

	// Step 3: Short-term / exact-substring fallback over authorized page_text (handles 1-char CJK or partial numbers)
	docPh := strings.Repeat("?,", len(authDocIDs))
	docPh = docPh[:len(docPh)-1]
	fbArgs := make([]any, 0, len(authDocIDs)+1)
	fbArgs = append(fbArgs, "%"+qLower+"%")
	for _, id := range authDocIDs {
		fbArgs = append(fbArgs, id)
	}
	fbSQL := fmt.Sprintf(
		`SELECT pt.document_id, pt.page_no, pt.source, pt.text_content
		 FROM page_text pt
		 JOIN documents d ON d.id = pt.document_id AND d.current_revision_id = pt.revision_id
		 WHERE LOWER(pt.text_content) LIKE ? AND pt.document_id IN (%s)
		 ORDER BY pt.page_no ASC`,
		docPh,
	)
	if fbRows, fbErr := s.Store.DB.Query(fbSQL, fbArgs...); fbErr == nil {
		defer fbRows.Close()
		for fbRows.Next() {
			var docID, src, content string
			var pageNo int
			if fbRows.Scan(&docID, &pageNo, &src, &content) == nil {
				exists := false
				for _, pm := range pageHitMap[docID] {
					if pm.PageNo == pageNo {
						exists = true
						break
					}
				}
				if !exists {
					snippet := ""
					if !metadataOnly {
						snippet = index.BuildSnippet(content, q, 140)
					}
					pageHitMap[docID] = append(pageHitMap[docID], model.PageMatch{
						PageNo:  pageNo,
						Source:  src,
						Snippet: snippet,
					})
				}
			}
		}
	}

	// Step 4: Combine metadata matches & fulltext matches cleanly (never count filenames as fulltext!)
	var hits []model.SearchHit
	for _, d := range authDocs {
		var metaFields []string
		checkMeta := func(field, val string) {
			if strings.Contains(strings.ToLower(val), qLower) {
				metaFields = append(metaFields, field)
			}
		}
		checkMeta("title", d.Title)
		checkMeta("doc_no", d.DocNo)
		checkMeta("cert_no", d.CertNo)
		checkMeta("issuer", d.Issuer)
		checkMeta("legal_entity", d.LegalEntity)
		checkMeta("fond", d.FondName)
		checkMeta("category", d.Category)
		checkMeta("cabinet", d.CabinetCode+" "+d.FolderNo)
		checkMeta("owner", d.OwnerName)
		checkMeta("tags", strings.Join(d.Tags, " "))
		checkMeta("notes", d.Notes)

		pMatches := pageHitMap[d.ID]
		if len(metaFields) == 0 && len(pMatches) == 0 {
			continue
		}
		matchType := "metadata"
		if len(metaFields) > 0 && len(pMatches) > 0 {
			matchType = "both"
		} else if len(pMatches) > 0 {
			matchType = "fulltext"
		}
		if pMatches == nil {
			pMatches = []model.PageMatch{}
		}
		if metaFields == nil {
			metaFields = []string{}
		}
		hits = append(hits, model.SearchHit{
			Document:      d,
			MatchType:     matchType,
			MatchedFields: metaFields,
			PageMatches:   pMatches,
		})
	}

	total := len(hits)
	page := f.Page
	if page < 1 {
		page = 1
	}
	pageSize := f.PageSize
	if pageSize <= 0 || pageSize > 200 {
		pageSize = 50
	}
	start := (page - 1) * pageSize
	if start >= total {
		return []model.SearchHit{}, total, nil
	}
	end := start + pageSize
	if end > total {
		end = total
	}
	return hits[start:end], total, nil
}

func (s *Service) GetDocumentDetail(user *model.User, docID string) (*model.DocumentDetail, error) {
	sc := s.ResolveScope(user)
	var d model.Document
	var isPerm int
	var tagsJSON string
	err := s.Store.DB.QueryRow(
		`SELECT d.id, d.doc_no, d.fond_id, COALESCE(fn.name,''), d.template_id, d.title, d.category, d.cert_no, d.issuer,
		        d.legal_entity, d.owner_id, d.owner_name, d.owner_avatar, d.security_level, d.status,
		        d.issue_date, d.expiry_date, d.is_permanent, d.cabinet_code, d.folder_no, d.current_revision_id,
		        d.tags_json, d.notes, d.version, d.created_by, d.created_at, d.updated_at
		 FROM documents d
		 LEFT JOIN fonds fn ON fn.id = d.fond_id
		 WHERE d.id = ?`,
		docID,
	).Scan(
		&d.ID, &d.DocNo, &d.FondID, &d.FondName, &d.TemplateID, &d.Title, &d.Category, &d.CertNo, &d.Issuer,
		&d.LegalEntity, &d.OwnerID, &d.OwnerName, &d.OwnerAvatar, &d.SecurityLevel, &d.Status,
		&d.IssueDate, &d.ExpiryDate, &isPerm, &d.CabinetCode, &d.FolderNo, &d.CurrentRevisionID,
		&tagsJSON, &d.Notes, &d.Version, &d.CreatedBy, &d.CreatedAt, &d.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewAppError(404, "not_found", "Document not found")
	}
	if err != nil {
		return nil, err
	}
	d.IsPermanent = isPerm == 1
	_ = json.Unmarshal([]byte(tagsJSON), &d.Tags)

	if !s.CanViewDoc(user, sc, d.FondID, d.SecurityLevel, d.OwnerID, d.ID) {
		// Return 404/403 without leaking details
		return nil, NewAppError(403, "forbidden", "Insufficient clearance or access rights for this document")
	}
	s.hydrateDocument(&d)

	// Revisions
	revs := []model.Revision{}
	if rRows, rErr := s.Store.DB.Query(
		`SELECT id, document_id, rev_no, status, cert_no, issue_date, expiry_date, is_permanent, issuer, summary,
		        total_pages, indexed_pages, ocr_status, supersedes_revision_id, renewal_task_id, created_by, created_by_name, created_at
		 FROM revisions WHERE document_id = ? ORDER BY rev_no DESC`,
		docID,
	); rErr == nil {
		defer rRows.Close()
		for rRows.Next() {
			var r model.Revision
			var rp int
			if rRows.Scan(&r.ID, &r.DocumentID, &r.RevNo, &r.Status, &r.CertNo, &r.IssueDate, &r.ExpiryDate, &rp, &r.Issuer, &r.Summary,
				&r.TotalPages, &r.IndexedPages, &r.OCRStatus, &r.SupersedesRevisionID, &r.RenewalTaskID, &r.CreatedBy, &r.CreatedByName, &r.CreatedAt) == nil {
				r.IsPermanent = rp == 1
				revs = append(revs, r)
			}
		}
	}

	// Files
	files := []model.FileRecord{}
	if fRows, fErr := s.Store.DB.Query(
		`SELECT id, revision_id, document_id, security_level, storage_key, orig_name, mime_type, size_bytes, sha256,
		        page_count, is_original_readonly, is_merged_archive, page_order_json, uploaded_by, created_at
		 FROM files WHERE document_id = ? ORDER BY created_at DESC`,
		docID,
	); fErr == nil {
		defer fRows.Close()
		for fRows.Next() {
			var fr model.FileRecord
			var ro, merged int
			var orderJSON string
			if fRows.Scan(&fr.ID, &fr.RevisionID, &fr.DocumentID, &fr.SecurityLevel, &fr.StorageKey, &fr.OrigName, &fr.MimeType, &fr.SizeBytes,
				&fr.SHA256, &fr.PageCount, &ro, &merged, &orderJSON, &fr.UploadedBy, &fr.CreatedAt) == nil {
				fr.IsOriginalReadonly = ro == 1
				fr.IsMergedArchive = merged == 1
				_ = json.Unmarshal([]byte(orderJSON), &fr.PageOrder)
				files = append(files, fr)
			}
		}
	}

	// Current revision pages
	pages, _ := s.ListRevisionPages(user, d.CurrentRevisionID)

	// Custody list
	custList := []model.Custody{}
	if cRows, cErr := s.Store.DB.Query(
		`SELECT c.id, c.document_id, c.revision_id, COALESCE(r.rev_no,1), c.cabinet_code, c.folder_no, c.physical_barcode,
		        c.status, c.current_loan_id, c.destroyed_approved_by, c.destroyed_at, c.notes, c.version, c.updated_at
		 FROM custody c
		 LEFT JOIN revisions r ON r.id = c.revision_id
		 WHERE c.document_id = ? ORDER BY r.rev_no DESC`,
		docID,
	); cErr == nil {
		for cRows.Next() {
			var c model.Custody
			if cRows.Scan(&c.ID, &c.DocumentID, &c.RevisionID, &c.RevNo, &c.CabinetCode, &c.FolderNo, &c.PhysicalBarcode,
				&c.Status, &c.CurrentLoanID, &c.DestroyedApprovedBy, &c.DestroyedAt, &c.Notes, &c.Version, &c.UpdatedAt) == nil {
				c.DocNo = d.DocNo
				c.DocTitle = d.Title
				custList = append(custList, c)
			}
		}
		cRows.Close()
		for i := range custList {
			if custList[i].CurrentLoanID != "" {
				_ = s.Store.DB.QueryRow(`SELECT borrower_name, due_at FROM loans WHERE id = ?`, custList[i].CurrentLoanID).Scan(&custList[i].CurrentBorrowerName, &custList[i].CurrentDueAt)
			}
		}
	}

	// Loans
	loans := []model.Loan{}
	if lRows, lErr := s.Store.DB.Query(
		`SELECT l.id, l.loan_no, l.custody_id, l.document_id, l.revision_id, COALESCE(r.rev_no,1),
		        l.borrower_id, l.borrower_name, l.approver_id, l.approver_name, l.purpose,
		        l.checkout_at, l.due_at, l.returned_at, l.status, l.renew_count, l.inspect_notes, l.loss_disposition, l.version, l.created_at, l.updated_at
		 FROM loans l
		 LEFT JOIN revisions r ON r.id = l.revision_id
		 WHERE l.document_id = ? ORDER BY l.created_at DESC`,
		docID,
	); lErr == nil {
		defer lRows.Close()
		for lRows.Next() {
			var l model.Loan
			if lRows.Scan(&l.ID, &l.LoanNo, &l.CustodyID, &l.DocumentID, &l.RevisionID, &l.RevNo,
				&l.BorrowerID, &l.BorrowerName, &l.ApproverID, &l.ApproverName, &l.Purpose,
				&l.CheckoutAt, &l.DueAt, &l.ReturnedAt, &l.Status, &l.RenewCount, &l.InspectNotes, &l.LossDisposition, &l.Version, &l.CreatedAt, &l.UpdatedAt) == nil {
				l.DocNo = d.DocNo
				l.DocTitle = d.Title
				loans = append(loans, l)
			}
		}
	}

	// Access grants
	grants := []model.AccessGrant{}
	now := nowUTC()
	if gRows, gErr := s.Store.DB.Query(
		`SELECT id, document_id, revision_id, grantee_id, grantee_name, purpose, allow_download, watermark_text,
		        expires_at, revoked_at, revoked_by, granted_by, granted_by_name, created_at
		 FROM access_grants WHERE document_id = ? ORDER BY created_at DESC`,
		docID,
	); gErr == nil {
		defer gRows.Close()
		for gRows.Next() {
			var g model.AccessGrant
			var ad int
			if gRows.Scan(&g.ID, &g.DocumentID, &g.RevisionID, &g.GranteeID, &g.GranteeName, &g.Purpose, &ad, &g.WatermarkText,
				&g.ExpiresAt, &g.RevokedAt, &g.RevokedBy, &g.GrantedBy, &g.GrantedByName, &g.CreatedAt) == nil {
				g.AllowDownload = ad == 1
				g.IsActive = g.RevokedAt == "" && g.ExpiresAt > now
				g.DocNo = d.DocNo
				g.DocTitle = d.Title
				grants = append(grants, g)
			}
		}
	}

	// Share grants
	shares := []model.ShareGrant{}
	if sRows, sErr := s.Store.DB.Query(
		`SELECT id, document_id, revision_id, short_code, label, allow_embed, watermark_text, passcode_hash,
		        max_uses, used_count, expires_at, revoked_at, created_by, created_by_name, created_at
		 FROM share_grants WHERE document_id = ? ORDER BY created_at DESC`,
		docID,
	); sErr == nil {
		defer sRows.Close()
		for sRows.Next() {
			var sg model.ShareGrant
			var ae int
			var pHash string
			if sRows.Scan(&sg.ID, &sg.DocumentID, &sg.RevisionID, &sg.ShortCode, &sg.Label, &ae, &sg.WatermarkText, &pHash,
				&sg.MaxUses, &sg.UsedCount, &sg.ExpiresAt, &sg.RevokedAt, &sg.CreatedBy, &sg.CreatedByName, &sg.CreatedAt) == nil {
				sg.AllowEmbed = ae == 1
				sg.HasPasscode = pHash != ""
				sg.IsActive = sg.RevokedAt == "" && sg.ExpiresAt > now && (sg.MaxUses == 0 || sg.UsedCount < sg.MaxUses)
				sg.DocNo = d.DocNo
				sg.DocTitle = d.Title
				sg.SecurityLevel = d.SecurityLevel
				shares = append(shares, sg)
			}
		}
	}

	// Retention holds
	holds := []model.RetentionHold{}
	if hRows, hErr := s.Store.DB.Query(
		`SELECT id, document_id, reason, hold_until, status, created_by, created_by_name, released_by, released_at, created_at
		 FROM retention_holds WHERE document_id = ? ORDER BY created_at DESC`,
		docID,
	); hErr == nil {
		defer hRows.Close()
		for hRows.Next() {
			var h model.RetentionHold
			if hRows.Scan(&h.ID, &h.DocumentID, &h.Reason, &h.HoldUntil, &h.Status, &h.CreatedBy, &h.CreatedByName, &h.ReleasedBy, &h.ReleasedAt, &h.CreatedAt) == nil {
				h.DocNo = d.DocNo
				h.DocTitle = d.Title
				holds = append(holds, h)
			}
		}
	}

	// Recent audit events
	audits := []model.AuditEvent{}
	if aRows, aErr := s.Store.DB.Query(
		`SELECT id, actor_id, actor_name, action, object_type, object_id, object_label, before_state, after_state, reason, source, request_id, created_at
		 FROM audit_events WHERE object_id = ? ORDER BY created_at DESC LIMIT 30`,
		docID,
	); aErr == nil {
		defer aRows.Close()
		for aRows.Next() {
			var a model.AuditEvent
			if aRows.Scan(&a.ID, &a.ActorID, &a.ActorName, &a.Action, &a.ObjectType, &a.ObjectID, &a.ObjectLabel,
				&a.BeforeState, &a.AfterState, &a.Reason, &a.Source, &a.RequestID, &a.CreatedAt) == nil {
				audits = append(audits, a)
			}
		}
	}

	canEdit := s.CanEditDoc(user, sc, d.FondID, d.OwnerID)
	canShare := canEdit && model.SecurityRank(d.SecurityLevel) <= model.SecurityRank(model.SecurityInternal)

	return &model.DocumentDetail{
		Document:       d,
		Revisions:      revs,
		Files:          files,
		Pages:          pages,
		CustodyList:    custList,
		Loans:          loans,
		AccessGrants:   grants,
		ShareGrants:    shares,
		RetentionHolds: holds,
		AuditEvents:    audits,
		CanDownload:    s.CanDownloadDoc(user, sc, d.FondID, d.SecurityLevel, d.OwnerID, d.ID),
		CanEdit:        canEdit,
		CanShare:       canShare,
		CanDestroy:     (sc.IsAdmin || sc.IsArchivist) && d.ActiveHoldCount == 0,
	}, nil
}

type CreateDocInput struct {
	FondID        string   `json:"fond_id"`
	TemplateID    string   `json:"template_id"`
	Title         string   `json:"title"`
	Category      string   `json:"category"`
	CertNo        string   `json:"cert_no"`
	Issuer        string   `json:"issuer"`
	LegalEntity   string   `json:"legal_entity"`
	OwnerID       int64    `json:"owner_id"`
	OwnerName     string   `json:"owner_name"`
	OwnerAvatar   string   `json:"owner_avatar"`
	SecurityLevel string   `json:"security_level"`
	Status        string   `json:"status"`
	IssueDate     string   `json:"issue_date"`
	ExpiryDate    string   `json:"expiry_date"`
	IsPermanent   bool     `json:"is_permanent"`
	CabinetCode   string   `json:"cabinet_code"`
	FolderNo      string   `json:"folder_no"`
	Tags          []string `json:"tags"`
	Notes         string   `json:"notes"`
	TotalPages    int      `json:"total_pages"`
	InitialPages  []struct {
		PageNo int    `json:"page_no"`
		Source string `json:"source"`
		Text   string `json:"text"`
	} `json:"initial_pages"`
}

func (s *Service) nextDocNoTx(tx *sql.Tx) string {
	var cnt int
	_ = tx.QueryRow(`SELECT COUNT(*) FROM documents`).Scan(&cnt)
	yr := time.Now().UTC().Format("2006")
	for i := cnt + 1; ; i++ {
		cand := fmt.Sprintf("ARC-%s-%04d", yr, i)
		var exists int
		if tx.QueryRow(`SELECT COUNT(*) FROM documents WHERE doc_no = ?`, cand).Scan(&exists) == nil && exists == 0 {
			return cand
		}
	}
}

func (s *Service) CreateDocument(user *model.User, in CreateDocInput) (*model.Document, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return nil, NewAppError(403, "forbidden", "Auditors cannot create documents")
	}
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" {
		return nil, NewAppError(422, "invalid_request", "Document title is required")
	}
	if in.FondID == "" {
		// Default to first active fond
		_ = s.Store.DB.QueryRow(`SELECT id FROM fonds WHERE is_active = 1 ORDER BY created_at ASC LIMIT 1`).Scan(&in.FondID)
	}
	if in.FondID == "" {
		return nil, NewAppError(422, "invalid_request", "Fond is required")
	}
	var fondEntity string
	if err := s.Store.DB.QueryRow(`SELECT legal_entity FROM fonds WHERE id = ?`, in.FondID).Scan(&fondEntity); err != nil {
		return nil, NewAppError(404, "not_found", "Fond not found")
	}
	if in.LegalEntity == "" {
		in.LegalEntity = fondEntity
	}
	if in.Category == "" {
		in.Category = "industry_license"
	}
	if !model.IsValidSecurityLevel(in.SecurityLevel) {
		in.SecurityLevel = model.SecurityInternal
	}
	// Prevent privilege escalation: user cannot create document above their own clearance unless admin/archivist
	if !sc.IsAdmin && !sc.IsArchivist {
		allowedRank := sc.MaxClearance
		if fc, ok := sc.FondClearance[in.FondID]; ok && fc > allowedRank {
			allowedRank = fc
		}
		if model.SecurityRank(in.SecurityLevel) > allowedRank {
			return nil, NewAppError(403, "forbidden", "Cannot create document above your security clearance")
		}
	}
	if in.Status == "" {
		in.Status = model.DocStatusActive
	}
	if !model.IsValidDocStatus(in.Status) {
		return nil, NewAppError(422, "invalid_request", "Invalid document status")
	}
	if in.OwnerID <= 0 {
		in.OwnerID = user.ID
		in.OwnerName = user.Nickname
		in.OwnerAvatar = user.Avatar
	}
	if in.OwnerName == "" {
		in.OwnerName = fmt.Sprintf("Member #%d", in.OwnerID)
	}
	if in.TotalPages < 1 {
		in.TotalPages = len(in.InitialPages)
		if in.TotalPages < 1 {
			in.TotalPages = 1
		}
	}

	now := nowUTC()
	docID := newID("doc")
	revID := newID("rev")
	tagsJSON, _ := json.Marshal(nonNilStrings(in.Tags))
	isPerm := 0
	if in.IsPermanent {
		isPerm = 1
		in.ExpiryDate = ""
	}

	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	docNo := s.nextDocNoTx(tx)
	if _, err := tx.Exec(
		`INSERT INTO documents(id, doc_no, fond_id, template_id, title, category, cert_no, issuer, legal_entity, owner_id, owner_name, owner_avatar, security_level, status, issue_date, expiry_date, is_permanent, cabinet_code, folder_no, current_revision_id, tags_json, notes, version, created_by, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
		docID, docNo, in.FondID, in.TemplateID, in.Title, in.Category, strings.TrimSpace(in.CertNo), strings.TrimSpace(in.Issuer),
		in.LegalEntity, in.OwnerID, in.OwnerName, in.OwnerAvatar, in.SecurityLevel, in.Status,
		in.IssueDate, in.ExpiryDate, isPerm, strings.TrimSpace(in.CabinetCode), strings.TrimSpace(in.FolderNo),
		revID, string(tagsJSON), in.Notes, user.ID, now, now,
	); err != nil {
		return nil, err
	}

	if err := syncDocTagsTx(tx, docID, in.Tags, now); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(
		`INSERT INTO revisions(id, document_id, rev_no, status, cert_no, issue_date, expiry_date, is_permanent, issuer, summary, total_pages, indexed_pages, ocr_status, supersedes_revision_id, renewal_task_id, created_by, created_by_name, created_at)
		 VALUES(?, ?, 1, 'active', ?, ?, ?, ?, ?, '初始归档版本', ?, 0, 'none', '', 0, ?, ?, ?)`,
		revID, docID, strings.TrimSpace(in.CertNo), in.IssueDate, in.ExpiryDate, isPerm, strings.TrimSpace(in.Issuer),
		in.TotalPages, user.ID, user.Nickname, now,
	); err != nil {
		return nil, err
	}

	// Create page_text rows for 1..TotalPages
	initPageMap := make(map[int]struct{ src, txt string })
	for _, ip := range in.InitialPages {
		if ip.PageNo >= 1 && ip.PageNo <= in.TotalPages {
			src := ip.Source
			if src == "" {
				if strings.TrimSpace(ip.Text) != "" {
					src = model.PageSourcePDFText
				} else {
					src = model.PageSourceNone
				}
			}
			initPageMap[ip.PageNo] = struct{ src, txt string }{src, ip.Text}
		}
	}
	for p := 1; p <= in.TotalPages; p++ {
		src := model.PageSourceNone
		txt := ""
		if ip, ok := initPageMap[p]; ok {
			src = ip.src
			txt = ip.txt
		}
		conf := 0.0
		if src == model.PageSourcePDFText || src == model.PageSourceManual {
			conf = 1.0
		} else if src == model.PageSourceOCRLocal {
			conf = 0.92
		}
		if _, err := tx.Exec(
			`INSERT INTO page_text(id, revision_id, document_id, page_no, source, text_content, confidence, updated_by, updated_by_name, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			newID("pg"), revID, docID, p, src, txt, conf, user.ID, user.Nickname, now,
		); err != nil {
			return nil, err
		}
	}

	if _, _, _, err := index.RebuildRevisionPostingsTx(tx, docID, revID); err != nil {
		return nil, err
	}

	// Create physical custody record
	barcode := "CAB-" + strings.TrimPrefix(docNo, "ARC-")
	if _, err := tx.Exec(
		`INSERT INTO custody(id, document_id, revision_id, cabinet_code, folder_no, physical_barcode, status, current_loan_id, notes, version, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, 'in_cabinet', '', '', 1, ?)`,
		newID("cust"), docID, revID, strings.TrimSpace(in.CabinetCode), strings.TrimSpace(in.FolderNo), barcode, now,
	); err != nil {
		return nil, err
	}

	s.RecordAudit(tx, user, "document.create", "document", docID, docNo+" "+in.Title, "", in.Status, "create/catalog document", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	det, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return nil, err
	}
	return &det.Document, nil
}

type UpdateDocInput struct {
	Version       int       `json:"version"`
	FondID        *string   `json:"fond_id"`
	Title         *string   `json:"title"`
	Category      *string   `json:"category"`
	CertNo        *string   `json:"cert_no"`
	Issuer        *string   `json:"issuer"`
	LegalEntity   *string   `json:"legal_entity"`
	OwnerID       *int64    `json:"owner_id"`
	OwnerName     *string   `json:"owner_name"`
	SecurityLevel *string   `json:"security_level"`
	Status        *string   `json:"status"`
	IssueDate     *string   `json:"issue_date"`
	ExpiryDate    *string   `json:"expiry_date"`
	IsPermanent   *bool     `json:"is_permanent"`
	CabinetCode   *string   `json:"cabinet_code"`
	FolderNo      *string   `json:"folder_no"`
	Tags          *[]string `json:"tags"`
	Notes         *string   `json:"notes"`
	Reason        string    `json:"reason"`
}

func (s *Service) UpdateDocument(user *model.User, docID string, in UpdateDocInput) (*model.Document, error) {
	sc := s.ResolveScope(user)
	det, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return nil, err
	}
	cur := det.Document
	if !s.CanEditDoc(user, sc, cur.FondID, cur.OwnerID) {
		return nil, NewAppError(403, "forbidden", "You do not have permission to edit this document")
	}
	if in.Version > 0 && in.Version != cur.Version {
		return nil, NewAppError(409, "version_conflict", "Document has been modified by another user", cur)
	}

	next := cur
	if in.FondID != nil && *in.FondID != "" {
		next.FondID = *in.FondID
	}
	if in.Title != nil && strings.TrimSpace(*in.Title) != "" {
		next.Title = strings.TrimSpace(*in.Title)
	}
	if in.Category != nil && *in.Category != "" {
		next.Category = *in.Category
	}
	if in.CertNo != nil {
		next.CertNo = strings.TrimSpace(*in.CertNo)
	}
	if in.Issuer != nil {
		next.Issuer = strings.TrimSpace(*in.Issuer)
	}
	if in.LegalEntity != nil {
		next.LegalEntity = strings.TrimSpace(*in.LegalEntity)
	}
	if in.OwnerID != nil && *in.OwnerID > 0 {
		next.OwnerID = *in.OwnerID
		if in.OwnerName != nil && *in.OwnerName != "" {
			next.OwnerName = *in.OwnerName
		}
	}
	if in.SecurityLevel != nil {
		if !model.IsValidSecurityLevel(*in.SecurityLevel) {
			return nil, NewAppError(422, "invalid_request", "Invalid security level")
		}
		next.SecurityLevel = *in.SecurityLevel
	}
	if in.Status != nil && *in.Status != "" {
		if !model.CanTransitionDocStatus(cur.Status, *in.Status) {
			return nil, NewAppError(409, "invalid_transition", fmt.Sprintf("Cannot transition document from %s to %s", cur.Status, *in.Status), cur)
		}
		next.Status = *in.Status
	}
	if in.IssueDate != nil {
		next.IssueDate = strings.TrimSpace(*in.IssueDate)
	}
	if in.IsPermanent != nil {
		next.IsPermanent = *in.IsPermanent
	}
	if in.ExpiryDate != nil {
		next.ExpiryDate = strings.TrimSpace(*in.ExpiryDate)
	}
	if next.IsPermanent {
		next.ExpiryDate = ""
	}
	if in.CabinetCode != nil {
		next.CabinetCode = strings.TrimSpace(*in.CabinetCode)
	}
	if in.FolderNo != nil {
		next.FolderNo = strings.TrimSpace(*in.FolderNo)
	}
	if in.Tags != nil {
		next.Tags = nonNilStrings(*in.Tags)
	}
	if in.Notes != nil {
		next.Notes = *in.Notes
	}

	now := nowUTC()
	tagsJSON, _ := json.Marshal(next.Tags)
	isPerm := 0
	if next.IsPermanent {
		isPerm = 1
	}

	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(
		`UPDATE documents SET fond_id=?, title=?, category=?, cert_no=?, issuer=?, legal_entity=?, owner_id=?, owner_name=?,
		 security_level=?, status=?, issue_date=?, expiry_date=?, is_permanent=?, cabinet_code=?, folder_no=?,
		 tags_json=?, notes=?, version=version+1, updated_at=?
		 WHERE id = ? AND version = ?`,
		next.FondID, next.Title, next.Category, next.CertNo, next.Issuer, next.LegalEntity, next.OwnerID, next.OwnerName,
		next.SecurityLevel, next.Status, next.IssueDate, next.ExpiryDate, isPerm, next.CabinetCode, next.FolderNo,
		string(tagsJSON), next.Notes, now, docID, cur.Version,
	)
	if err != nil {
		return nil, err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return nil, NewAppError(409, "version_conflict", "Concurrent update conflict")
	}
	// Sync files security_level & current custody cabinet/folder
	_, _ = tx.Exec(`UPDATE files SET security_level = ? WHERE document_id = ?`, next.SecurityLevel, docID)
	_, _ = tx.Exec(`UPDATE custody SET cabinet_code = ?, folder_no = ?, updated_at = ? WHERE document_id = ? AND revision_id = ?`,
		next.CabinetCode, next.FolderNo, now, docID, cur.CurrentRevisionID)
	if in.Tags != nil {
		_ = syncDocTagsTx(tx, docID, next.Tags, now)
	}

	s.RecordAudit(tx, user, "document.update", "document", docID, next.DocNo+" "+next.Title, cur.Status, next.Status, in.Reason, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	updated, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return nil, err
	}
	return &updated.Document, nil
}

type CreateRevisionInput struct {
	CertNo        string `json:"cert_no"`
	IssueDate     string `json:"issue_date"`
	ExpiryDate    string `json:"expiry_date"`
	IsPermanent   bool   `json:"is_permanent"`
	Issuer        string `json:"issuer"`
	Summary       string `json:"summary"`
	CabinetCode   string `json:"cabinet_code"`
	FolderNo      string `json:"folder_no"`
	TotalPages    int    `json:"total_pages"`
	RenewalTaskID int64  `json:"renewal_task_id"`
}

// CreateRevision registers and activates a new renewal revision for a document.
// CRITICAL PRD BLOCKING RULE:
// Even when the old revision's physical original is currently checked out on an active loan,
// the new revision CAN become active immediately, and the old physical loan MUST remain intact!
func (s *Service) CreateRevision(user *model.User, docID string, in CreateRevisionInput) (*model.Revision, error) {
	sc := s.ResolveScope(user)
	det, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return nil, err
	}
	cur := det.Document
	if !s.CanEditDoc(user, sc, cur.FondID, cur.OwnerID) {
		return nil, NewAppError(403, "forbidden", "You do not have permission to register a new revision")
	}
	if cur.Status == model.DocStatusArchived {
		return nil, NewAppError(409, "conflict", "Archived document cannot be renewed directly")
	}

	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var maxRev int
	_ = tx.QueryRow(`SELECT COALESCE(MAX(rev_no), 0) FROM revisions WHERE document_id = ?`, docID).Scan(&maxRev)
	nextRevNo := maxRev + 1
	revID := newID("rev")
	now := nowUTC()

	certNo := strings.TrimSpace(in.CertNo)
	if certNo == "" {
		certNo = cur.CertNo
	}
	issuer := strings.TrimSpace(in.Issuer)
	if issuer == "" {
		issuer = cur.Issuer
	}
	totalPages := in.TotalPages
	if totalPages < 1 {
		totalPages = 1
	}
	isPerm := 0
	expiry := strings.TrimSpace(in.ExpiryDate)
	if in.IsPermanent {
		isPerm = 1
		expiry = ""
	}
	summary := strings.TrimSpace(in.Summary)
	if summary == "" {
		summary = fmt.Sprintf("换发新版本 v%d", nextRevNo)
	}

	// Mark previous active revision(s) as superseded — NEVER touch their custody or active loans!
	if _, err := tx.Exec(
		`UPDATE revisions SET status = 'superseded' WHERE document_id = ? AND status = 'active'`,
		docID,
	); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(
		`INSERT INTO revisions(id, document_id, rev_no, status, cert_no, issue_date, expiry_date, is_permanent, issuer, summary, total_pages, indexed_pages, ocr_status, supersedes_revision_id, renewal_task_id, created_by, created_by_name, created_at)
		 VALUES(?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, 0, 'none', ?, ?, ?, ?, ?)`,
		revID, docID, nextRevNo, certNo, strings.TrimSpace(in.IssueDate), expiry, isPerm, issuer, summary,
		totalPages, cur.CurrentRevisionID, in.RenewalTaskID, user.ID, user.Nickname, now,
	); err != nil {
		return nil, err
	}

	// Initialize blank page_text rows for the new revision
	for p := 1; p <= totalPages; p++ {
		if _, err := tx.Exec(
			`INSERT INTO page_text(id, revision_id, document_id, page_no, source, text_content, confidence, updated_by, updated_by_name, updated_at)
			 VALUES(?, ?, ?, ?, 'none', '', 0, ?, ?, ?)`,
			newID("pg"), revID, docID, p, user.ID, user.Nickname, now,
		); err != nil {
			return nil, err
		}
	}

	cab := strings.TrimSpace(in.CabinetCode)
	if cab == "" {
		cab = cur.CabinetCode
	}
	fld := strings.TrimSpace(in.FolderNo)
	if fld == "" {
		fld = cur.FolderNo
	}

	// Create a SEPARATE physical custody record for the new revision's physical original
	// so the old revision's custody & active loan stay 100% preserved!
	barcode := fmt.Sprintf("CAB-%s-V%d", strings.TrimPrefix(cur.DocNo, "ARC-"), nextRevNo)
	if _, err := tx.Exec(
		`INSERT INTO custody(id, document_id, revision_id, cabinet_code, folder_no, physical_barcode, status, current_loan_id, notes, version, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, 'in_cabinet', '', '新版原件入柜', 1, ?)`,
		newID("cust"), docID, revID, cab, fld, barcode, now,
	); err != nil {
		return nil, err
	}

	// Update document to point to new active revision
	if _, err := tx.Exec(
		`UPDATE documents SET current_revision_id=?, cert_no=?, issuer=?, issue_date=?, expiry_date=?, is_permanent=?,
		 cabinet_code=?, folder_no=?, status='active', version=version+1, updated_at=?
		 WHERE id = ?`,
		revID, certNo, issuer, strings.TrimSpace(in.IssueDate), expiry, isPerm, cab, fld, now, docID,
	); err != nil {
		return nil, err
	}

	s.RecordAudit(tx, user, "revision.create", "document", docID, cur.DocNo+" v"+strconv.Itoa(nextRevNo), cur.CurrentRevisionID, revID, summary, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &model.Revision{
		ID:                   revID,
		DocumentID:           docID,
		RevNo:                nextRevNo,
		Status:               "active",
		CertNo:               certNo,
		IssueDate:            strings.TrimSpace(in.IssueDate),
		ExpiryDate:           expiry,
		IsPermanent:          in.IsPermanent,
		Issuer:               issuer,
		Summary:              summary,
		TotalPages:           totalPages,
		IndexedPages:         0,
		OCRStatus:            "none",
		SupersedesRevisionID: cur.CurrentRevisionID,
		RenewalTaskID:        in.RenewalTaskID,
		CreatedBy:            user.ID,
		CreatedByName:        user.Nickname,
		CreatedAt:            now,
	}, nil
}

func (s *Service) TransferOwner(user *model.User, docID string, newOwnerID int64, newOwnerName, reason string) (*model.Document, error) {
	sc := s.ResolveScope(user)
	det, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return nil, err
	}
	if !s.CanEditDoc(user, sc, det.Document.FondID, det.Document.OwnerID) {
		return nil, NewAppError(403, "forbidden", "Insufficient permission to transfer owner")
	}
	if newOwnerID <= 0 {
		return nil, NewAppError(422, "invalid_request", "New owner is required")
	}
	if strings.TrimSpace(newOwnerName) == "" {
		newOwnerName = fmt.Sprintf("Member #%d", newOwnerID)
	}
	now := nowUTC()
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(
		`UPDATE documents SET owner_id=?, owner_name=?, version=version+1, updated_at=? WHERE id=?`,
		newOwnerID, newOwnerName, now, docID,
	); err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "document.transfer_owner", "document", docID, det.Document.DocNo, det.Document.OwnerName, newOwnerName, reason, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	updated, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return nil, err
	}
	return &updated.Document, nil
}

func (s *Service) LinkRenewalTask(user *model.User, docID string, taskID int64) error {
	sc := s.ResolveScope(user)
	det, err := s.GetDocumentDetail(user, docID)
	if err != nil {
		return err
	}
	if !s.CanEditDoc(user, sc, det.Document.FondID, det.Document.OwnerID) {
		return NewAppError(403, "forbidden", "Insufficient permission")
	}
	if taskID <= 0 {
		return NewAppError(422, "invalid_request", "A valid host task_id is required")
	}
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`UPDATE revisions SET renewal_task_id = ? WHERE id = ?`, taskID, det.Document.CurrentRevisionID)
	if err != nil {
		return err
	}
	s.RecordAudit(tx, user, "renewal.link_task", "document", docID, det.Document.DocNo, "", fmt.Sprintf("task_id=%d", taskID), "host addTask confirmed", "ui", "")
	return tx.Commit()
}

// Page Text & Index Rebuild

func (s *Service) ListRevisionPages(user *model.User, revID string) ([]model.PageText, error) {
	if revID == "" {
		return []model.PageText{}, nil
	}
	var docID, fondID, sec string
	var ownerID int64
	err := s.Store.DB.QueryRow(
		`SELECT r.document_id, d.fond_id, d.security_level, d.owner_id
		 FROM revisions r JOIN documents d ON d.id = r.document_id WHERE r.id = ?`,
		revID,
	).Scan(&docID, &fondID, &sec, &ownerID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewAppError(404, "not_found", "Revision not found")
	}
	if err != nil {
		return nil, err
	}
	sc := s.ResolveScope(user)
	if !s.CanViewDoc(user, sc, fondID, sec, ownerID, docID) {
		return nil, NewAppError(403, "forbidden", "Access denied")
	}

	rows, err := s.Store.DB.Query(
		`SELECT id, revision_id, document_id, page_no, source, text_content, confidence, updated_by, updated_by_name, updated_at
		 FROM page_text WHERE revision_id = ? ORDER BY page_no ASC`,
		revID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.PageText{}
	for rows.Next() {
		var p model.PageText
		if rows.Scan(&p.ID, &p.RevisionID, &p.DocumentID, &p.PageNo, &p.Source, &p.TextContent, &p.Confidence, &p.UpdatedBy, &p.UpdatedByName, &p.UpdatedAt) == nil {
			out = append(out, p)
		}
	}
	return out, nil
}

type SavePageTextInput struct {
	Source      string  `json:"source"` // pdf_text | ocr_local | manual | none
	TextContent string  `json:"text_content"`
	Confidence  float64 `json:"confidence"`
}

type SavePageTextResult struct {
	Page         model.PageText `json:"page"`
	TotalPages   int            `json:"total_pages"`
	IndexedPages int            `json:"indexed_pages"`
	OCRStatus    string         `json:"ocr_status"`
}

// SavePageText updates a single page's text (manual entry, PDF text extraction, or browser OCR)
// and immediately rebuilds postings + indexed_pages/total_pages coverage.
func (s *Service) SavePageText(user *model.User, revID string, pageNo int, in SavePageTextInput) (*SavePageTextResult, error) {
	if pageNo < 1 {
		return nil, NewAppError(422, "invalid_request", "page_no must be >= 1")
	}
	var docID, fondID, sec, docNo string
	var ownerID int64
	err := s.Store.DB.QueryRow(
		`SELECT r.document_id, d.fond_id, d.security_level, d.owner_id, d.doc_no
		 FROM revisions r JOIN documents d ON d.id = r.document_id WHERE r.id = ?`,
		revID,
	).Scan(&docID, &fondID, &sec, &ownerID, &docNo)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewAppError(404, "not_found", "Revision not found")
	}
	if err != nil {
		return nil, err
	}
	sc := s.ResolveScope(user)
	if !s.CanEditDoc(user, sc, fondID, ownerID) {
		return nil, NewAppError(403, "forbidden", "Insufficient permission to edit page text")
	}

	text := strings.TrimSpace(in.TextContent)
	src := in.Source
	if text == "" {
		src = model.PageSourceNone
	} else if src != model.PageSourcePDFText && src != model.PageSourceOCRLocal && src != model.PageSourceManual {
		src = model.PageSourceManual
	}
	conf := in.Confidence
	if conf <= 0 {
		if src == model.PageSourceManual || src == model.PageSourcePDFText {
			conf = 1.0
		} else if src == model.PageSourceOCRLocal {
			conf = 0.90
		}
	}
	now := nowUTC()

	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var pgID string
	qErr := tx.QueryRow(`SELECT id FROM page_text WHERE revision_id = ? AND page_no = ?`, revID, pageNo).Scan(&pgID)
	if errors.Is(qErr, sql.ErrNoRows) {
		pgID = newID("pg")
		if _, err := tx.Exec(
			`INSERT INTO page_text(id, revision_id, document_id, page_no, source, text_content, confidence, updated_by, updated_by_name, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			pgID, revID, docID, pageNo, src, text, conf, user.ID, user.Nickname, now,
		); err != nil {
			return nil, err
		}
	} else if qErr != nil {
		return nil, qErr
	} else {
		if _, err := tx.Exec(
			`UPDATE page_text SET source=?, text_content=?, confidence=?, updated_by=?, updated_by_name=?, updated_at=? WHERE id=?`,
			src, text, conf, user.ID, user.Nickname, now, pgID,
		); err != nil {
			return nil, err
		}
	}

	totalPages, indexedPages, ocrStatus, err := index.RebuildRevisionPostingsTx(tx, docID, revID)
	if err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "page_text.update", "document", docID, fmt.Sprintf("%s p.%d", docNo, pageNo), "", fmt.Sprintf("%s (%d/%d)", src, indexedPages, totalPages), "page text curated & reindexed", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &SavePageTextResult{
		Page: model.PageText{
			ID:            pgID,
			RevisionID:    revID,
			DocumentID:    docID,
			PageNo:        pageNo,
			Source:        src,
			TextContent:   text,
			Confidence:    conf,
			UpdatedBy:     user.ID,
			UpdatedByName: user.Nickname,
			UpdatedAt:     now,
		},
		TotalPages:   totalPages,
		IndexedPages: indexedPages,
		OCRStatus:    ocrStatus,
	}, nil
}

func (s *Service) ReindexRevision(user *model.User, revID string) (int, int, string, error) {
	var docID, fondID, docNo string
	var ownerID int64
	err := s.Store.DB.QueryRow(
		`SELECT r.document_id, d.fond_id, d.owner_id, d.doc_no
		 FROM revisions r JOIN documents d ON d.id = r.document_id WHERE r.id = ?`,
		revID,
	).Scan(&docID, &fondID, &ownerID, &docNo)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, 0, "", NewAppError(404, "not_found", "Revision not found")
	}
	if err != nil {
		return 0, 0, "", err
	}
	sc := s.ResolveScope(user)
	if !s.CanEditDoc(user, sc, fondID, ownerID) {
		return 0, 0, "", NewAppError(403, "forbidden", "Insufficient permission")
	}
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return 0, 0, "", err
	}
	defer tx.Rollback()
	total, indexed, status, err := index.RebuildRevisionPostingsTx(tx, docID, revID)
	if err != nil {
		return 0, 0, "", err
	}
	s.RecordAudit(tx, user, "revision.reindex", "document", docID, docNo, "", fmt.Sprintf("%d/%d", indexed, total), "page-level index rebuild", "ui", "")
	if err := tx.Commit(); err != nil {
		return 0, 0, "", err
	}
	return total, indexed, status, nil
}

// Inbox Upload, Safe Magic-Byte Sniffing, ZIP Unpack, Scope-Isolated Deduplication & Page Merge

var allowedExtensions = map[string]bool{
	".pdf": true, ".png": true, ".jpg": true, ".jpeg": true, ".webp": true, ".txt": true, ".zip": true,
}

func detectSafeFileType(filename string, data []byte) (string, error) {
	ext := strings.ToLower(filepath.Ext(filename))
	if !allowedExtensions[ext] {
		return "", NewAppError(422, "invalid_file_type", "Unsupported file extension: "+ext)
	}
	if len(data) == 0 {
		return "", NewAppError(422, "empty_file", "File is empty")
	}
	sniff := http.DetectContentType(data)
	switch ext {
	case ".pdf":
		if !bytes.HasPrefix(data, []byte("%PDF-")) {
			return "", NewAppError(422, "invalid_magic", "File does not have a valid PDF signature")
		}
		return "application/pdf", nil
	case ".png":
		if !bytes.HasPrefix(data, []byte{0x89, 0x50, 0x4E, 0x47}) {
			return "", NewAppError(422, "invalid_magic", "File does not have a valid PNG signature")
		}
		return "image/png", nil
	case ".jpg", ".jpeg":
		if len(data) < 3 || data[0] != 0xFF || data[1] != 0xD8 || data[2] != 0xFF {
			return "", NewAppError(422, "invalid_magic", "File does not have a valid JPEG signature")
		}
		return "image/jpeg", nil
	case ".webp":
		if len(data) < 12 || !bytes.Equal(data[:4], []byte("RIFF")) || !bytes.Equal(data[8:12], []byte("WEBP")) {
			return "", NewAppError(422, "invalid_magic", "File does not have a valid WebP signature")
		}
		return "image/webp", nil
	case ".txt":
		if !strings.HasPrefix(sniff, "text/") && !strings.HasPrefix(sniff, "application/octet-stream") {
			return "", NewAppError(422, "invalid_magic", "Invalid plain text file")
		}
		return "text/plain; charset=utf-8", nil
	case ".zip":
		if !bytes.HasPrefix(data, []byte("PK\x03\x04")) {
			return "", NewAppError(422, "invalid_magic", "File does not have a valid ZIP signature")
		}
		return "application/zip", nil
	}
	return "", NewAppError(422, "invalid_file_type", "Unsupported file type")
}

func estimatePDFPages(data []byte) int {
	cnt := bytes.Count(data, []byte("/Type /Page"))
	// Subtract /Type /Pages container
	pagesObj := bytes.Count(data, []byte("/Type /Pages"))
	n := cnt - pagesObj
	if n < 1 {
		n = 1
	}
	if n > 200 {
		n = 200
	}
	return n
}

type DuplicateHint struct {
	Duplicate         bool             `json:"duplicate"`
	SameHashDocs      []model.Document `json:"same_hash_docs"`
	SuspectedCertDocs []model.Document `json:"suspected_cert_docs"`
}

// CheckDuplicate checks SHA-256 and cert_no strictly inside the caller's authorized scope & clearance.
// CRITICAL PRD BLOCKING RULE: Low-privilege users NEVER learn about the existence of confidential/secret docs!
func (s *Service) CheckDuplicate(user *model.User, shaHex, certNo string) (*DuplicateHint, error) {
	sc := s.ResolveScope(user)
	hint := &DuplicateHint{
		SameHashDocs:      []model.Document{},
		SuspectedCertDocs: []model.Document{},
	}
	if sc.IsAuditorOnly {
		return hint, nil
	}

	seenHash := make(map[string]bool)
	if shaHex = strings.TrimSpace(strings.ToLower(shaHex)); shaHex != "" {
		rows, err := s.Store.DB.Query(
			`SELECT DISTINCT d.id, d.doc_no, d.fond_id, d.title, d.cert_no, d.security_level, d.status, d.owner_id
			 FROM files f JOIN documents d ON d.id = f.document_id
			 WHERE LOWER(f.sha256) = ?`,
			shaHex,
		)
		if err == nil {
			var candidates []model.Document
			for rows.Next() {
				var d model.Document
				if rows.Scan(&d.ID, &d.DocNo, &d.FondID, &d.Title, &d.CertNo, &d.SecurityLevel, &d.Status, &d.OwnerID) == nil {
					candidates = append(candidates, d)
				}
			}
			rows.Close()
			for _, d := range candidates {
				if s.CanViewDoc(user, sc, d.FondID, d.SecurityLevel, d.OwnerID, d.ID) && !seenHash[d.ID] {
					seenHash[d.ID] = true
					hint.SameHashDocs = append(hint.SameHashDocs, d)
				}
			}
		}
	}

	seenCert := make(map[string]bool)
	if certNo = strings.TrimSpace(certNo); certNo != "" {
		rows, err := s.Store.DB.Query(
			`SELECT id, doc_no, fond_id, title, cert_no, security_level, status, owner_id
			 FROM documents WHERE LOWER(cert_no) = LOWER(?)`,
			certNo,
		)
		if err == nil {
			var candidates []model.Document
			for rows.Next() {
				var d model.Document
				if rows.Scan(&d.ID, &d.DocNo, &d.FondID, &d.Title, &d.CertNo, &d.SecurityLevel, &d.Status, &d.OwnerID) == nil {
					candidates = append(candidates, d)
				}
			}
			rows.Close()
			for _, d := range candidates {
				if s.CanViewDoc(user, sc, d.FondID, d.SecurityLevel, d.OwnerID, d.ID) && !seenCert[d.ID] {
					seenCert[d.ID] = true
					hint.SuspectedCertDocs = append(hint.SuspectedCertDocs, d)
				}
			}
		}
	}

	hint.Duplicate = len(hint.SameHashDocs) > 0 || len(hint.SuspectedCertDocs) > 0
	return hint, nil
}

type UploadResult struct {
	Document  model.Document   `json:"document"`
	Files     []model.FileRecord `json:"files"`
	Duplicate DuplicateHint    `json:"duplicate"`
}

func (s *Service) UploadInboxFile(user *model.User, fondID, docID, filename string, data []byte) (*UploadResult, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return nil, NewAppError(403, "forbidden", "Auditors cannot upload files")
	}
	if int64(len(data)) > s.Cfg.MaxFileBytes {
		return nil, NewAppError(413, "file_too_large", fmt.Sprintf("File exceeds single-file limit (%d MB)", s.Cfg.MaxFileBytes/(1024*1024)))
	}
	storage := s.GetStorageStatus()
	if storage.UsedBytes+int64(len(data)) > storage.QuotaBytes {
		return nil, NewAppError(413, "quota_exceeded", "Workspace storage quota exceeded; read and export remain available")
	}

	mimeType, err := detectSafeFileType(filename, data)
	if err != nil {
		return nil, err
	}

	type extractedItem struct {
		name     string
		mimeType string
		data     []byte
		pages    int
		text     string
	}
	var items []extractedItem

	if mimeType == "application/zip" {
		zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if err != nil {
			return nil, NewAppError(422, "invalid_zip", "Unable to read ZIP archive")
		}
		const maxEntries = 30
		maxUncompressed := s.Cfg.MaxFileBytes * 3
		var totalUncompressed int64
		for _, f := range zr.File {
			if f.FileInfo().IsDir() || strings.HasPrefix(f.Name, "__MACOSX") || strings.Contains(f.Name, "..") {
				continue
			}
			if len(items) >= maxEntries {
				return nil, NewAppError(422, "zip_budget_exceeded", "ZIP archive exceeds maximum entry count (30)")
			}
			rc, err := f.Open()
			if err != nil {
				continue
			}
			limited := io.LimitReader(rc, s.Cfg.MaxFileBytes+1)
			raw, readErr := io.ReadAll(limited)
			rc.Close()
			if readErr != nil || int64(len(raw)) > s.Cfg.MaxFileBytes {
				return nil, NewAppError(413, "zip_entry_too_large", "ZIP entry exceeds single-file size limit")
			}
			totalUncompressed += int64(len(raw))
			if totalUncompressed > maxUncompressed {
				return nil, NewAppError(413, "zip_budget_exceeded", "ZIP decompressed size exceeds safety budget")
			}
			base := filepath.Base(f.Name)
			mt, mtErr := detectSafeFileType(base, raw)
			if mtErr != nil || mt == "application/zip" {
				continue
			}
			pg := 1
			txt := ""
			if mt == "application/pdf" {
				pg = estimatePDFPages(raw)
			} else if strings.HasPrefix(mt, "text/") {
				txt = string(raw)
			}
			items = append(items, extractedItem{name: base, mimeType: mt, data: raw, pages: pg, text: txt})
		}
		if len(items) == 0 {
			return nil, NewAppError(422, "empty_zip", "No supported PDF/image/text files found in ZIP archive")
		}
	} else {
		pg := 1
		txt := ""
		if mimeType == "application/pdf" {
			pg = estimatePDFPages(data)
		} else if strings.HasPrefix(mimeType, "text/") {
			txt = string(data)
		}
		items = append(items, extractedItem{name: filepath.Base(filename), mimeType: mimeType, data: data, pages: pg, text: txt})
	}

	// Check scope-isolated duplicate hint for the first uploaded artifact
	firstHash := sha256Hex(items[0].data)
	dupHint, _ := s.CheckDuplicate(user, firstHash, "")

	var targetDoc *model.Document
	if docID != "" {
		det, err := s.GetDocumentDetail(user, docID)
		if err != nil {
			return nil, err
		}
		if !s.CanEditDoc(user, sc, det.Document.FondID, det.Document.OwnerID) {
			return nil, NewAppError(403, "forbidden", "Cannot attach files to this document")
		}
		targetDoc = &det.Document
	} else {
		title := strings.TrimSuffix(filepath.Base(filename), filepath.Ext(filename))
		if title == "" {
			title = "未命名扫描件"
		}
		totalPages := 0
		for _, it := range items {
			totalPages += it.pages
		}
		created, err := s.CreateDocument(user, CreateDocInput{
			FondID:        fondID,
			Title:         title,
			Category:      "industry_license",
			SecurityLevel: model.SecurityInternal,
			Status:        model.DocStatusInbox,
			TotalPages:    totalPages,
		})
		if err != nil {
			return nil, err
		}
		targetDoc = created
	}

	if err := os.MkdirAll(s.Cfg.FilesDir, 0o755); err != nil {
		return nil, err
	}

	now := nowUTC()
	var savedFiles []model.FileRecord
	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	pageCursor := 1
	for _, it := range items {
		fileID := newID("file")
		ext := strings.ToLower(filepath.Ext(it.name))
		storageKey := fmt.Sprintf("%s_%s%s", time.Now().UTC().Format("20060102"), randomHex(12), ext)
		if err := os.WriteFile(filepath.Join(s.Cfg.FilesDir, storageKey), it.data, 0o644); err != nil {
			return nil, err
		}
		sumHex := sha256Hex(it.data)
		if _, err := tx.Exec(
			`INSERT INTO files(id, revision_id, document_id, security_level, storage_key, orig_name, mime_type, size_bytes, sha256, page_count, is_original_readonly, is_merged_archive, page_order_json, uploaded_by, created_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, '[]', ?, ?)`,
			fileID, targetDoc.CurrentRevisionID, targetDoc.ID, targetDoc.SecurityLevel, storageKey, it.name, it.mimeType,
			len(it.data), sumHex, it.pages, user.ID, now,
		); err != nil {
			return nil, err
		}
		if strings.TrimSpace(it.text) != "" {
			_, _ = tx.Exec(
				`INSERT OR REPLACE INTO page_text(id, revision_id, document_id, page_no, source, text_content, confidence, updated_by, updated_by_name, updated_at)
				 VALUES(?, ?, ?, ?, 'pdf_text', ?, 1.0, ?, ?, ?)`,
				newID("pg"), targetDoc.CurrentRevisionID, targetDoc.ID, pageCursor, strings.TrimSpace(it.text), user.ID, user.Nickname, now,
			)
		}
		pageCursor += it.pages
		savedFiles = append(savedFiles, model.FileRecord{
			ID:                 fileID,
			RevisionID:         targetDoc.CurrentRevisionID,
			DocumentID:         targetDoc.ID,
			SecurityLevel:      targetDoc.SecurityLevel,
			OrigName:           it.name,
			MimeType:           it.mimeType,
			SizeBytes:          int64(len(it.data)),
			SHA256:             sumHex,
			PageCount:          it.pages,
			IsOriginalReadonly: true,
			UploadedBy:         user.ID,
			CreatedAt:          now,
		})
	}

	_, _, _, _ = index.RebuildRevisionPostingsTx(tx, targetDoc.ID, targetDoc.CurrentRevisionID)
	s.RecordAudit(tx, user, "inbox.upload", "document", targetDoc.ID, targetDoc.DocNo, "", fmt.Sprintf("files=%d", len(savedFiles)), filename, "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	refreshed, _ := s.GetDocumentDetail(user, targetDoc.ID)
	if refreshed != nil {
		targetDoc = &refreshed.Document
	}
	return &UploadResult{
		Document:  *targetDoc,
		Files:     savedFiles,
		Duplicate: *dupHint,
	}, nil
}

type MergePagesInput struct {
	DocumentID string `json:"document_id"`
	PageOrder  []int  `json:"page_order"`
	Label      string `json:"label"`
}

// MergeArchiveCopy creates a read-only merged archival copy referencing the chosen page order while leaving original uploaded files untouched.
func (s *Service) MergeArchiveCopy(user *model.User, in MergePagesInput) (*model.FileRecord, error) {
	sc := s.ResolveScope(user)
	det, err := s.GetDocumentDetail(user, in.DocumentID)
	if err != nil {
		return nil, err
	}
	if !s.CanEditDoc(user, sc, det.Document.FondID, det.Document.OwnerID) {
		return nil, NewAppError(403, "forbidden", "Insufficient permission to merge archive pages")
	}
	order := in.PageOrder
	if len(order) == 0 {
		for i := 1; i <= det.Document.TotalPages; i++ {
			order = append(order, i)
		}
	}
	orderJSON, _ := json.Marshal(order)

	// Build merged manifest bytes (safe PDF summary containing ordered page references; original files remain intact and read-only)
	summaryLines := []string{
		"%PDF-1.4",
		fmt.Sprintf("%% Merged Archive Copy for %s (%s) Order=%s", det.Document.DocNo, det.Document.CertNo, string(orderJSON)),
		"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
		"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
		"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >> endobj",
		"xref\n0 4\n0000000000 65535 f \n0000000010 00000 n \n0000000060 00000 n \n0000000118 00000 n \n",
		"trailer << /Size 4 /Root 1 0 R >>\nstartxref\n180\n%%EOF\n",
	}
	raw := []byte(strings.Join(summaryLines, "\n"))
	storageKey := fmt.Sprintf("merged_%s_%s.pdf", time.Now().UTC().Format("20060102"), randomHex(10))
	if err := os.WriteFile(filepath.Join(s.Cfg.FilesDir, storageKey), raw, 0o644); err != nil {
		return nil, err
	}
	fileID := newID("file")
	origName := strings.TrimSpace(in.Label)
	if origName == "" {
		origName = fmt.Sprintf("%s-merged-archive.pdf", det.Document.DocNo)
	}
	if !strings.HasSuffix(strings.ToLower(origName), ".pdf") {
		origName += ".pdf"
	}
	sumHex := sha256Hex(raw)
	now := nowUTC()

	tx, err := s.Store.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(
		`INSERT INTO files(id, revision_id, document_id, security_level, storage_key, orig_name, mime_type, size_bytes, sha256, page_count, is_original_readonly, is_merged_archive, page_order_json, uploaded_by, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, 0, 1, ?, ?, ?)`,
		fileID, det.Document.CurrentRevisionID, det.Document.ID, det.Document.SecurityLevel, storageKey, origName,
		len(raw), sumHex, len(order), string(orderJSON), user.ID, now,
	); err != nil {
		return nil, err
	}
	s.RecordAudit(tx, user, "inbox.merge", "document", det.Document.ID, det.Document.DocNo, "", string(orderJSON), "merged ordered archive copy", "ui", "")
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &model.FileRecord{
		ID:                 fileID,
		RevisionID:         det.Document.CurrentRevisionID,
		DocumentID:         det.Document.ID,
		SecurityLevel:      det.Document.SecurityLevel,
		OrigName:           origName,
		MimeType:           "application/pdf",
		SizeBytes:          int64(len(raw)),
		SHA256:             sumHex,
		PageCount:          len(order),
		IsOriginalReadonly: false,
		IsMergedArchive:    true,
		PageOrder:          order,
		UploadedBy:         user.ID,
		CreatedAt:          now,
	}, nil
}

// GetAuthorizedFilePath verifies live permissions on every preview/download request.
func (s *Service) GetAuthorizedFilePath(user *model.User, fileID string, isDownload bool) (*model.FileRecord, string, error) {
	var fr model.FileRecord
	var fondID, sec string
	var ownerID int64
	var ro, merged int
	err := s.Store.DB.QueryRow(
		`SELECT f.id, f.revision_id, f.document_id, d.fond_id, d.security_level, d.owner_id,
		        f.storage_key, f.orig_name, f.mime_type, f.size_bytes, f.sha256, f.page_count, f.is_original_readonly, f.is_merged_archive, f.created_at
		 FROM files f JOIN documents d ON d.id = f.document_id
		 WHERE f.id = ?`,
		fileID,
	).Scan(
		&fr.ID, &fr.RevisionID, &fr.DocumentID, &fondID, &sec, &ownerID,
		&fr.StorageKey, &fr.OrigName, &fr.MimeType, &fr.SizeBytes, &fr.SHA256, &fr.PageCount, &ro, &merged, &fr.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", NewAppError(404, "not_found", "File not found")
	}
	if err != nil {
		return nil, "", err
	}
	fr.SecurityLevel = sec
	fr.IsOriginalReadonly = ro == 1
	fr.IsMergedArchive = merged == 1

	sc := s.ResolveScope(user)
	if isDownload {
		if !s.CanDownloadDoc(user, sc, fondID, sec, ownerID, fr.DocumentID) {
			return nil, "", NewAppError(403, "forbidden", "Download authorization denied or revoked")
		}
	} else {
		if !s.CanViewDoc(user, sc, fondID, sec, ownerID, fr.DocumentID) {
			return nil, "", NewAppError(403, "forbidden", "Preview authorization denied")
		}
	}

	fullPath := filepath.Join(s.Cfg.FilesDir, filepath.Base(fr.StorageKey))
	if _, statErr := os.Stat(fullPath); statErr != nil {
		return nil, "", NewAppError(404, "file_missing", "Stored file artifact is unavailable")
	}
	if isDownload {
		s.RecordAudit(nil, user, "file.download", "document", fr.DocumentID, fr.OrigName, "", fr.SHA256[:12], "authorized file download", "ui", "")
	}
	return &fr, fullPath, nil
}

// CSV Import & Export (UTF-8 BOM, Formula Injection Defense, Leading Zero Preservation)

func csvFormulaSafe(s string) string {
	trimmed := strings.TrimLeft(s, " \t")
	if trimmed != "" {
		switch trimmed[0] {
		case '=', '+', '-', '@':
			return "'" + s
		}
	}
	return s
}

func (s *Service) ExportDocumentsCSV(user *model.User, f DocumentFilter) ([]byte, error) {
	f.Page = 1
	f.PageSize = 10000
	docs, _, err := s.ListDocuments(user, f)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	// UTF-8 BOM
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{
		"doc_no", "title", "fond_name", "legal_entity", "category", "cert_no", "issuer",
		"owner_name", "security_level", "status", "issue_date", "expiry_date", "is_permanent",
		"cabinet_code", "folder_no", "ocr_coverage", "custody_status", "tags", "exported_at_utc",
	})
	ts := nowUTC()
	for _, d := range docs {
		perm := "false"
		if d.IsPermanent {
			perm = "true"
		}
		certVal := d.CertNo
		if strings.HasPrefix(certVal, "0") {
			certVal = "\t" + certVal // Preserve leading zeros in spreadsheet apps
		}
		_ = w.Write([]string{
			csvFormulaSafe(d.DocNo),
			csvFormulaSafe(d.Title),
			csvFormulaSafe(d.FondName),
			csvFormulaSafe(d.LegalEntity),
			csvFormulaSafe(d.Category),
			csvFormulaSafe(certVal),
			csvFormulaSafe(d.Issuer),
			csvFormulaSafe(d.OwnerName),
			d.SecurityLevel,
			d.Status,
			d.IssueDate,
			d.ExpiryDate,
			perm,
			csvFormulaSafe(d.CabinetCode),
			csvFormulaSafe(d.FolderNo),
			fmt.Sprintf("%d/%d", d.IndexedPages, d.TotalPages),
			d.CustodyStatus,
			csvFormulaSafe(strings.Join(d.Tags, ";")),
			ts,
		})
	}
	w.Flush()
	s.RecordAudit(nil, user, "export.csv", "documents", "filtered", fmt.Sprintf("rows=%d", len(docs)), "", "exported", "CSV UTF-8 BOM export", "ui", "")
	return buf.Bytes(), nil
}

type CSVPreviewRow struct {
	RowNum        int    `json:"row_num"`
	Action        string `json:"action"` // create, update, duplicate, error
	Title         string `json:"title"`
	CertNo        string `json:"cert_no"`
	FondCode      string `json:"fond_code"`
	Category      string `json:"category"`
	SecurityLevel string `json:"security_level"`
	ExpiryDate    string `json:"expiry_date"`
	CabinetCode   string `json:"cabinet_code"`
	FolderNo      string `json:"folder_no"`
	Issuer        string `json:"issuer"`
	Error         string `json:"error,omitempty"`
}

type CSVPreviewResult struct {
	TotalRows     int             `json:"total_rows"`
	CreateCount   int             `json:"create_count"`
	UpdateCount   int             `json:"update_count"`
	DuplicateCnt  int             `json:"duplicate_count"`
	ErrorCount    int             `json:"error_count"`
	Rows          []CSVPreviewRow `json:"rows"`
}

func (s *Service) PreviewCSVImport(user *model.User, csvData []byte) (*CSVPreviewResult, error) {
	sc := s.ResolveScope(user)
	if sc.IsAuditorOnly {
		return nil, NewAppError(403, "forbidden", "Auditors cannot import documents")
	}
	if len(csvData) > 10*1024*1024 {
		return nil, NewAppError(413, "csv_too_large", "CSV exceeds 10 MB limit; please split into smaller batches")
	}
	// Strip UTF-8 BOM
	csvData = bytes.TrimPrefix(csvData, []byte{0xEF, 0xBB, 0xBF})
	r := csv.NewReader(bytes.NewReader(csvData))
	r.FieldsPerRecord = -1
	records, err := r.ReadAll()
	if err != nil {
		return nil, NewAppError(422, "invalid_csv", "Unable to parse CSV: "+err.Error())
	}
	if len(records) < 2 {
		return nil, NewAppError(422, "empty_csv", "CSV must contain a header row and at least one data row")
	}
	if len(records)-1 > 10000 {
		return nil, NewAppError(422, "too_many_rows", "CSV exceeds 10,000 rows limit; please split into batches")
	}

	headerIdx := make(map[string]int)
	for i, h := range records[0] {
		headerIdx[strings.ToLower(strings.TrimSpace(h))] = i
	}
	col := func(row []string, name string) string {
		if idx, ok := headerIdx[name]; ok && idx < len(row) {
			return strings.TrimSpace(row[idx])
		}
		return ""
	}

	res := &CSVPreviewResult{Rows: []CSVPreviewRow{}}
	seenCert := make(map[string]bool)

	for i := 1; i < len(records); i++ {
		row := records[i]
		pr := CSVPreviewRow{
			RowNum:        i + 1,
			Title:         col(row, "title"),
			CertNo:        col(row, "cert_no"),
			FondCode:      col(row, "fond_code"),
			Category:      col(row, "category"),
			SecurityLevel: col(row, "security_level"),
			ExpiryDate:    col(row, "expiry_date"),
			CabinetCode:   col(row, "cabinet_code"),
			FolderNo:      col(row, "folder_no"),
			Issuer:        col(row, "issuer"),
		}
		res.TotalRows++
		if pr.Title == "" {
			pr.Action = "error"
			pr.Error = "Missing required field: title"
			res.ErrorCount++
			res.Rows = append(res.Rows, pr)
			continue
		}
		if pr.SecurityLevel == "" {
			pr.SecurityLevel = model.SecurityInternal
		}
		if !model.IsValidSecurityLevel(pr.SecurityLevel) {
			pr.Action = "error"
			pr.Error = "Invalid security_level: " + pr.SecurityLevel
			res.ErrorCount++
			res.Rows = append(res.Rows, pr)
			continue
		}
		if pr.ExpiryDate != "" {
			if _, dErr := time.Parse("2006-01-02", pr.ExpiryDate); dErr != nil {
				pr.Action = "error"
				pr.Error = "Invalid expiry_date format (expected YYYY-MM-DD)"
				res.ErrorCount++
				res.Rows = append(res.Rows, pr)
				continue
			}
		}
		if pr.CertNo != "" {
			if seenCert[strings.ToLower(pr.CertNo)] {
				pr.Action = "duplicate"
				res.DuplicateCnt++
				res.Rows = append(res.Rows, pr)
				continue
			}
			seenCert[strings.ToLower(pr.CertNo)] = true
			// Scope-safe duplicate check
			hint, _ := s.CheckDuplicate(user, "", pr.CertNo)
			if hint != nil && len(hint.SuspectedCertDocs) > 0 {
				pr.Action = "duplicate"
				res.DuplicateCnt++
				res.Rows = append(res.Rows, pr)
				continue
			}
		}
		pr.Action = "create"
		res.CreateCount++
		res.Rows = append(res.Rows, pr)
	}
	return res, nil
}

func (s *Service) CommitCSVImport(user *model.User, filename string, csvData []byte) (*CSVPreviewResult, error) {
	preview, err := s.PreviewCSVImport(user, csvData)
	if err != nil {
		return nil, err
	}
	// Resolve fond code -> fond ID
	fondByCode := make(map[string]string)
	var defaultFondID string
	if rows, qErr := s.Store.DB.Query(`SELECT id, code FROM fonds WHERE is_active = 1 ORDER BY created_at ASC`); qErr == nil {
		for rows.Next() {
			var id, code string
			if rows.Scan(&id, &code) == nil {
				fondByCode[strings.ToUpper(code)] = id
				if defaultFondID == "" {
					defaultFondID = id
				}
			}
		}
		rows.Close()
	}

	createdCnt := 0
	for _, row := range preview.Rows {
		if row.Action != "create" {
			continue
		}
		fid := defaultFondID
		if row.FondCode != "" {
			if mapped, ok := fondByCode[strings.ToUpper(row.FondCode)]; ok {
				fid = mapped
			}
		}
		cat := row.Category
		if cat == "" {
			cat = "industry_license"
		}
		_, cErr := s.CreateDocument(user, CreateDocInput{
			FondID:        fid,
			Title:         row.Title,
			Category:      cat,
			CertNo:        row.CertNo,
			Issuer:        row.Issuer,
			SecurityLevel: row.SecurityLevel,
			Status:        model.DocStatusActive,
			ExpiryDate:    row.ExpiryDate,
			IsPermanent:   row.ExpiryDate == "",
			CabinetCode:   row.CabinetCode,
			FolderNo:      row.FolderNo,
		})
		if cErr == nil {
			createdCnt++
		}
	}

	_, _ = s.Store.DB.Exec(
		`INSERT INTO import_runs(id, actor_id, actor_name, filename, total_rows, created_rows, updated_rows, skipped_rows, error_rows, status, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, 0, ?, ?, 'committed', ?)`,
		newID("imp"), user.ID, user.Nickname, filename, preview.TotalRows, createdCnt, preview.DuplicateCnt, preview.ErrorCount, nowUTC(),
	)
	s.RecordAudit(nil, user, "import.csv", "import_run", filename, filename, "", fmt.Sprintf("created=%d,skipped=%d,err=%d", createdCnt, preview.DuplicateCnt, preview.ErrorCount), "CSV batch import", "ui", "")
	preview.CreateCount = createdCnt
	return preview, nil
}

func syncDocTagsTx(tx *sql.Tx, docID string, tagNames []string, now string) error {
	if _, err := tx.Exec(`DELETE FROM document_tags WHERE document_id = ?`, docID); err != nil {
		return err
	}
	for _, raw := range tagNames {
		name := strings.TrimSpace(raw)
		if name == "" {
			continue
		}
		var tagID string
		err := tx.QueryRow(`SELECT id FROM tags WHERE name = ?`, name).Scan(&tagID)
		if errors.Is(err, sql.ErrNoRows) {
			tagID = newID("tag")
			if _, err := tx.Exec(`INSERT INTO tags(id, name, color, created_at) VALUES(?, ?, '#2563EB', ?)`, tagID, name, now); err != nil {
				return err
			}
		} else if err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO document_tags(document_id, tag_id) VALUES(?, ?)`, docID, tagID); err != nil {
			return err
		}
	}
	return nil
}

func nonNilStrings(in []string) []string {
	out := make([]string, 0, len(in))
	seen := make(map[string]bool)
	for _, s := range in {
		t := strings.TrimSpace(s)
		if t != "" && !seen[t] {
			seen[t] = true
			out = append(out, t)
		}
	}
	return out
}
