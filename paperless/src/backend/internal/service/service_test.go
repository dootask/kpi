package service_test

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dootask/paperless/internal/config"
	"github.com/dootask/paperless/internal/db"
	"github.com/dootask/paperless/internal/model"
	"github.com/dootask/paperless/internal/seed"
	"github.com/dootask/paperless/internal/service"
)

func setupTestService(t *testing.T) (*service.Service, *model.User, *model.User, *model.User) {
	t.Helper()
	dir := t.TempDir()
	cfg := &config.Config{
		DataDir:      dir,
		FilesDir:     filepath.Join(dir, "files"),
		TempDir:      filepath.Join(dir, "tmp"),
		DBPath:       filepath.Join(dir, "paperless.db"),
		MaxFileBytes: 20 * 1024 * 1024,
		QuotaBytes:   50 * 1024 * 1024,
		Version:      "0.1.0",
	}
	store, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { store.Close() })

	if err := seed.SeedIfEmpty(store.DB, cfg.FilesDir); err != nil {
		t.Fatalf("SeedIfEmpty: %v", err)
	}
	svc := service.New(store, cfg)

	admin := &model.User{
		ID:            1,
		Nickname:      "林致远",
		IsSystemAdmin: true,
		IsAdmin:       true,
		DepartmentIDs: []int{1, 2, 3},
	}
	lowUser := &model.User{
		ID:            99,
		Nickname:      "普通部门成员",
		IsSystemAdmin: false,
		IsAdmin:       false,
		DepartmentIDs: []int{1}, // Internal clearance on fond-hq only, NEVER confidential/secret
	}
	auditor := &model.User{
		ID:       88,
		Nickname: "独立审计员",
	}
	if _, err := svc.UpsertRoleBinding(admin, service.UpsertRoleBindingInput{
		UserID:           auditor.ID,
		UserName:         auditor.Nickname,
		Role:             model.RoleAuditor,
		MaxSecurityLevel: model.SecurityPublic,
	}); err != nil {
		t.Fatalf("create auditor role: %v", err)
	}

	return svc, admin, lowUser, auditor
}

// Blocking Case 1:
// 三页中一页无文本应显示 2/3 并可补录且索引重建，补录后全文检索立即命中该页；且不把文件名充作全文命中。
func TestBlocking_ThreePageOCR2of3AndRebuildIndex(t *testing.T) {
	svc, admin, _, _ := setupTestService(t)

	// Seeded doc-iso-002 has 3 pages, page 2 is empty -> must display 2/3 (partial)
	det, err := svc.GetDocumentDetail(admin, "doc-iso-002")
	if err != nil {
		t.Fatalf("GetDocumentDetail: %v", err)
	}
	if det.Document.TotalPages != 3 || det.Document.IndexedPages != 2 || det.Document.OCRStatus != "partial" {
		t.Fatalf("expected 2/3 partial OCR coverage, got %d/%d (%s)", det.Document.IndexedPages, det.Document.TotalPages, det.Document.OCRStatus)
	}

	// Searching a unique phrase not yet transcribed must return 0 fulltext hits
	hitsBefore, _, err := svc.SearchAuthorizedDocs(admin, "核验专用编码XYZ998", service.DocumentFilter{}, false)
	if err != nil {
		t.Fatalf("SearchAuthorizedDocs before: %v", err)
	}
	if len(hitsBefore) != 0 {
		t.Fatalf("expected 0 hits before transcription, got %d", len(hitsBefore))
	}

	// Verify filename alone is NOT treated as a fulltext page match
	fnHits, _, err := svc.SearchAuthorizedDocs(admin, "iso9001-cqc-88412.pdf", service.DocumentFilter{}, false)
	if err != nil {
		t.Fatalf("SearchAuthorizedDocs filename: %v", err)
	}
	for _, h := range fnHits {
		if len(h.PageMatches) > 0 {
			t.Fatalf("filename must never be counted as fulltext page match")
		}
	}

	// Complete page 2 via manual / local OCR transcription
	res, err := svc.SavePageText(admin, det.Document.CurrentRevisionID, 2, service.SavePageTextInput{
		Source:      model.PageSourceManual,
		TextContent: "English Appendix: Certificate validity verification code 核验专用编码XYZ998 for international bidding.",
	})
	if err != nil {
		t.Fatalf("SavePageText page 2: %v", err)
	}
	if res.TotalPages != 3 || res.IndexedPages != 3 || res.OCRStatus != "complete" {
		t.Fatalf("expected 3/3 complete after saving page 2, got %d/%d (%s)", res.IndexedPages, res.TotalPages, res.OCRStatus)
	}

	// Immediately searchable in full-text index with page_no == 2!
	hitsAfter, total, err := svc.SearchAuthorizedDocs(admin, "核验专用编码XYZ998", service.DocumentFilter{}, false)
	if err != nil {
		t.Fatalf("SearchAuthorizedDocs after: %v", err)
	}
	if total != 1 || len(hitsAfter) != 1 || hitsAfter[0].Document.ID != "doc-iso-002" {
		t.Fatalf("expected 1 hit for doc-iso-002 after rebuild, got total=%d", total)
	}
	if len(hitsAfter[0].PageMatches) != 1 || hitsAfter[0].PageMatches[0].PageNo != 2 {
		t.Fatalf("expected page match on page 2, got %+v", hitsAfter[0].PageMatches)
	}
	if hitsAfter[0].PageMatches[0].Source != model.PageSourceManual {
		t.Fatalf("expected source manual, got %s", hitsAfter[0].PageMatches[0].Source)
	}
}

// Blocking Case 2:
// 低权限搜同证号/摘要去重不泄露涉密档案存在性。
func TestBlocking_LowPrivilegeZeroExistenceLeakage(t *testing.T) {
	svc, admin, lowUser, auditor := setupTestService(t)

	// Admin can find secret patent ZL202410982311.6 and confidential ICP license 沪B2-20240892
	adminHits, adminTotal, err := svc.SearchAuthorizedDocs(admin, "ZL202410982311.6", service.DocumentFilter{}, false)
	if err != nil || adminTotal != 1 || len(adminHits) != 1 {
		t.Fatalf("admin should find secret patent, got total=%d err=%v", adminTotal, err)
	}

	// Low-privilege user searching SAME cert_no MUST get 0 hits and 0 total
	lowHits, lowTotal, err := svc.SearchAuthorizedDocs(lowUser, "ZL202410982311.6", service.DocumentFilter{}, false)
	if err != nil {
		t.Fatalf("lowUser search error: %v", err)
	}
	if lowTotal != 0 || len(lowHits) != 0 {
		t.Fatalf("SECURITY LEAK: low-privilege user saw %d hits for secret cert_no", lowTotal)
	}

	// Low-privilege user searching confidential ICP cert_no MUST get 0 hits
	lowConfHits, lowConfTotal, _ := svc.SearchAuthorizedDocs(lowUser, "沪B2-20240892", service.DocumentFilter{}, false)
	if lowConfTotal != 0 || len(lowConfHits) != 0 {
		t.Fatalf("SECURITY LEAK: low-privilege user saw confidential doc via cert_no")
	}

	// Grab exact SHA-256 of the secret document's file
	secretDet, _ := svc.GetDocumentDetail(admin, "doc-sec-006")
	secretSHA := secretDet.Files[0].SHA256

	// Admin duplicate check detects duplicate
	adminDup, err := svc.CheckDuplicate(admin, secretSHA, "ZL202410982311.6")
	if err != nil || !adminDup.Duplicate {
		t.Fatalf("admin should detect duplicate on authorized secret doc")
	}

	// Low-privilege duplicate check on SAME SHA-256 & cert_no MUST NOT leak existence!
	lowDup, err := svc.CheckDuplicate(lowUser, secretSHA, "ZL202410982311.6")
	if err != nil {
		t.Fatalf("lowUser check-duplicate err: %v", err)
	}
	if lowDup.Duplicate || len(lowDup.SameHashDocs) > 0 || len(lowDup.SuspectedCertDocs) > 0 {
		t.Fatalf("SECURITY LEAK: low-privilege duplicate check leaked secret doc: %+v", lowDup)
	}

	// Auditor cannot view documents or search results either
	audHits, audTotal, _ := svc.SearchAuthorizedDocs(auditor, "91310115MA1K48X29G", service.DocumentFilter{}, false)
	if audTotal != 0 || len(audHits) != 0 {
		t.Fatalf("auditor should see 0 documents")
	}
}

// Blocking Case 3:
// 旧证在借时新证可生效，且绝对不消除旧借阅记录！
func TestBlocking_NewRevisionActivatesWhileOldOriginalCheckedOut(t *testing.T) {
	svc, admin, _, _ := setupTestService(t)

	// doc-ht-003 has rev-ht-003-v1 currently checked out on active loan 'loan-seed-001'
	beforeDet, err := svc.GetDocumentDetail(admin, "doc-ht-003")
	if err != nil {
		t.Fatalf("GetDocumentDetail before: %v", err)
	}
	oldRevID := beforeDet.Document.CurrentRevisionID
	if len(beforeDet.Loans) != 1 || beforeDet.Loans[0].Status != model.LoanStatusActive {
		t.Fatalf("expected 1 active loan before renewal, got %+v", beforeDet.Loans)
	}

	// Register & activate new revision v2 while v1 physical original is still checked out!
	newRev, err := svc.CreateRevision(admin, "doc-ht-003", service.CreateRevisionInput{
		CertNo:     "GR202631009988",
		IssueDate:  "2026-12-20",
		ExpiryDate: "2029-12-19",
		Summary:    "2026 复审换发新版高新技术企业证书",
		TotalPages: 2,
	})
	if err != nil {
		t.Fatalf("CreateRevision should succeed while old original is checked out: %v", err)
	}
	if newRev.RevNo != 2 || newRev.Status != "active" {
		t.Fatalf("expected active rev v2, got %+v", newRev)
	}

	afterDet, err := svc.GetDocumentDetail(admin, "doc-ht-003")
	if err != nil {
		t.Fatalf("GetDocumentDetail after: %v", err)
	}
	if afterDet.Document.CurrentRevisionID != newRev.ID || afterDet.Document.Status != model.DocStatusActive {
		t.Fatalf("document did not activate new revision")
	}

	// Verify old loan is STILL active and tied to oldRevID!
	foundOldLoan := false
	for _, l := range afterDet.Loans {
		if l.ID == "loan-seed-001" && l.RevisionID == oldRevID && l.Status == model.LoanStatusActive {
			foundOldLoan = true
		}
	}
	if !foundOldLoan {
		t.Fatalf("OLD PHYSICAL LOAN WAS CLEARED OR CORRUPTED! loans=%+v", afterDet.Loans)
	}

	// Verify we now have 2 custody records: old one still 'checked_out', new one 'in_cabinet'
	oldCheckedOut, newInCabinet := false, false
	for _, c := range afterDet.CustodyList {
		if c.RevisionID == oldRevID && c.Status == model.CustodyCheckedOut {
			oldCheckedOut = true
		}
		if c.RevisionID == newRev.ID && c.Status == model.CustodyInCabinet {
			newInCabinet = true
		}
	}
	if !oldCheckedOut || !newInCabinet {
		t.Fatalf("expected old custody checked_out and new custody in_cabinet, got %+v", afterDet.CustodyList)
	}
}

// Blocking Case 4:
// 打包后撤权下载即时失败（Real-time re-authorization on bundle download）
func TestBlocking_BundleDownloadFailsImmediatelyAfterRevoke(t *testing.T) {
	svc, admin, lowUser, _ := setupTestService(t)

	// Grant lowUser temporary electronic download access to confidential doc-icp-004
	grant, err := svc.CreateAccessGrant(admin, service.CreateAccessGrantInput{
		DocumentID:    "doc-icp-004",
		GranteeID:     lowUser.ID,
		GranteeName:   lowUser.Nickname,
		Purpose:       "临时资质投标打包",
		AllowDownload: true,
		ExpireHours:   24,
	})
	if err != nil {
		t.Fatalf("CreateAccessGrant: %v", err)
	}

	// lowUser creates a qualification bundle containing doc-icp-004
	bnd, err := svc.CreateBundle(lowUser, service.BundlePreviewInput{
		Name:        "临时投标包",
		DocumentIDs: []string{"doc-icp-004"},
	})
	if err != nil {
		t.Fatalf("CreateBundle: %v", err)
	}

	// Before revocation: download succeeds and returns a valid ZIP containing manifest & SHA256SUMS
	fn, zipBytes, err := svc.BuildBundleZIP(lowUser, bnd.ID)
	if err != nil {
		t.Fatalf("BuildBundleZIP before revoke should succeed: %v", err)
	}
	if !strings.HasSuffix(fn, ".zip") || len(zipBytes) == 0 {
		t.Fatalf("invalid zip output: %s (%d bytes)", fn, len(zipBytes))
	}
	zr, zErr := zip.NewReader(bytes.NewReader(zipBytes), int64(len(zipBytes)))
	if zErr != nil {
		t.Fatalf("corrupt zip: %v", zErr)
	}
	hasManifest, hasSums := false, false
	for _, f := range zr.File {
		if f.Name == "manifest.csv" {
			hasManifest = true
		}
		if f.Name == "SHA256SUMS.txt" {
			hasSums = true
		}
	}
	if !hasManifest || !hasSums {
		t.Fatalf("bundle zip missing manifest.csv or SHA256SUMS.txt")
	}

	// Now REVOKE the electronic access grant!
	if err := svc.RevokeAccessGrant(admin, grant.ID, "项目变更即时撤权"); err != nil {
		t.Fatalf("RevokeAccessGrant: %v", err)
	}

	// Download of the ALREADY-CREATED bundle MUST fail immediately with 403!
	_, _, dlErr := svc.BuildBundleZIP(lowUser, bnd.ID)
	if dlErr == nil {
		t.Fatalf("SECURITY BUG: bundle download succeeded after access grant revocation!")
	}
	ae, ok := service.IsAppError(dlErr)
	if !ok || ae.Status != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden after revoke, got %v", dlErr)
	}
}

// Blocking Case 5:
// 保留冻结阻止销毁 + 独立审批校验
func TestBlocking_RetentionHoldBlocksDestructionAndDualApproval(t *testing.T) {
	svc, admin, _, _ := setupTestService(t)

	// doc-icp-004 has active retention hold 'hold-seed-001'
	err := svc.DestroyDocument(admin, "doc-icp-004", service.DestroyDocInput{
		ApproverID:   2,
		ApproverName: "苏婉清",
		Reason:       "尝试销毁冻结中的档案",
	})
	if err == nil {
		t.Fatalf("expected destruction to be blocked by active retention hold")
	}
	ae, ok := service.IsAppError(err)
	if !ok || ae.Status != http.StatusConflict || ae.Code != "retention_hold_active" {
		t.Fatalf("expected 409 retention_hold_active, got %v", err)
	}

	// Release hold
	if err := svc.ReleaseRetentionHold(admin, "hold-seed-001", "审计结束解除冻结"); err != nil {
		t.Fatalf("ReleaseRetentionHold: %v", err)
	}

	// Self-approval MUST fail with 403
	errSelf := svc.DestroyDocument(admin, "doc-icp-004", service.DestroyDocInput{
		ApproverID:   admin.ID,
		ApproverName: admin.Nickname,
		Reason:       "自审销毁",
	})
	if ae2, ok := service.IsAppError(errSelf); !ok || ae2.Status != http.StatusForbidden {
		t.Fatalf("expected 403 independent_approval_required for self-approval, got %v", errSelf)
	}

	// Independent approver after hold release succeeds
	if err := svc.DestroyDocument(admin, "doc-icp-004", service.DestroyDocInput{
		ApproverID:   2,
		ApproverName: "苏婉清",
		Reason:       "已过保管期且独立审批通过",
	}); err != nil {
		t.Fatalf("DestroyDocument after hold release with independent approver failed: %v", err)
	}
}

// Blocking Case 6:
// 涉密（confidential / secret）严禁外部分享；公开副本允许分享且撤权后中性报错
func TestBlocking_ClassifiedForbidsExternalShare(t *testing.T) {
	svc, admin, _, _ := setupTestService(t)

	for _, docID := range []string{"doc-icp-004", "doc-sec-006"} {
		_, err := svc.CreateShareGrant(admin, service.CreateShareInput{
			DocumentID: docID,
			Label:      "尝试外发涉密证照",
			AllowEmbed: true,
		})
		ae, ok := service.IsAppError(err)
		if !ok || ae.Status != http.StatusForbidden || ae.Code != "classified_share_forbidden" {
			t.Fatalf("expected 403 classified_share_forbidden for %s, got %v", docID, err)
		}
	}

	// Public document doc-iso-002 can be shared with passcode and embed
	sg, err := svc.CreateShareGrant(admin, service.CreateShareInput{
		DocumentID:  "doc-iso-002",
		Label:       "招投标方查验",
		AllowEmbed:  true,
		Passcode:    "2026",
		ExpireHours: 24,
	})
	if err != nil || sg.ShareToken == "" {
		t.Fatalf("CreateShareGrant for public doc failed: %v", err)
	}

	// Without passcode -> needs_passcode=true
	v1, err := svc.ResolvePublicShare(sg.ShareToken, "", true)
	if err != nil || !v1.NeedsPasscode {
		t.Fatalf("expected needs_passcode=true, got %+v err=%v", v1, err)
	}
	// With correct passcode -> returns public projection
	v2, err := svc.ResolvePublicShare(sg.ShareToken, "2026", true)
	if err != nil || v2.NeedsPasscode || v2.Document == nil || v2.Document.DocNo != "ARC-2026-0002" {
		t.Fatalf("expected valid public doc view, got %+v err=%v", v2, err)
	}

	// Revoke share -> neutral 404
	if err := svc.RevokeShareGrant(admin, sg.ID); err != nil {
		t.Fatalf("RevokeShareGrant: %v", err)
	}
	_, errRev := svc.ResolvePublicShare(sg.ShareToken, "2026", false)
	if ae, ok := service.IsAppError(errRev); !ok || ae.Status != http.StatusNotFound {
		t.Fatalf("expected neutral 404 after share revoke, got %v", errRev)
	}
}

// Bonus Case 7: Single physical custody allows at most 1 active loan, CSV import/export safety, safe upload magic check
func TestGovernance_SingleActiveLoanAndSafeUploadAndCSV(t *testing.T) {
	svc, admin, _, _ := setupTestService(t)

	// Checkout doc-biz-001 -> succeeds
	loan1, err := svc.CheckoutPhysical(admin, service.CheckoutInput{
		DocumentID:   "doc-biz-001",
		BorrowerID:   2,
		BorrowerName: "苏婉清",
		Purpose:      "银行对公账户变更核验",
		DueDays:      5,
	})
	if err != nil {
		t.Fatalf("first checkout failed: %v", err)
	}
	// Second concurrent checkout on SAME physical original MUST fail 409!
	_, err2 := svc.CheckoutPhysical(admin, service.CheckoutInput{
		DocumentID:   "doc-biz-001",
		BorrowerID:   3,
		BorrowerName: "周明辉",
		Purpose:      "重复借阅",
	})
	if ae, ok := service.IsAppError(err2); !ok || ae.Status != http.StatusConflict {
		t.Fatalf("expected 409 already_checked_out on second checkout, got %v", err2)
	}

	// Return -> pending_inspect -> returned
	if _, err := svc.ReturnLoan(admin, loan1.ID, service.ReturnLoanInput{Stage: model.LoanStatusPendingInspect, InspectNotes: "已交回待查验印章"}); err != nil {
		t.Fatalf("return pending_inspect failed: %v", err)
	}
	if _, err := svc.ReturnLoan(admin, loan1.ID, service.ReturnLoanInput{Stage: model.LoanStatusReturned, InspectNotes: "完好入柜"}); err != nil {
		t.Fatalf("return final failed: %v", err)
	}

	// Magic-byte mismatch upload (.pdf extension with plain text bytes) MUST fail 422
	_, upErr := svc.UploadInboxFile(admin, "fond-hq", "", "fake.pdf", []byte("not a real pdf"))
	if ae, ok := service.IsAppError(upErr); !ok || ae.Status != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 invalid_magic for fake pdf, got %v", upErr)
	}

	// Valid PDF upload creates inbox doc and real file with SHA-256
	validPDF := []byte("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n")
	upRes, err := svc.UploadInboxFile(admin, "fond-hq", "", "new-license.pdf", validPDF)
	if err != nil || len(upRes.Files) != 1 {
		t.Fatalf("valid PDF upload failed: %v", err)
	}
	sum := sha256.Sum256(validPDF)
	if upRes.Files[0].SHA256 != hex.EncodeToString(sum[:]) {
		t.Fatalf("sha256 mismatch")
	}

	// CSV formula injection defense & UTF-8 BOM
	csvOut, err := svc.ExportDocumentsCSV(admin, service.DocumentFilter{})
	if err != nil || !bytes.HasPrefix(csvOut, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatalf("CSV export missing UTF-8 BOM")
	}
}
