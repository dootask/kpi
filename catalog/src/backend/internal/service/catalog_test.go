package service_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dootask/catalog/internal/config"
	"github.com/dootask/catalog/internal/db"
	"github.com/dootask/catalog/internal/model"
	"github.com/dootask/catalog/internal/seed"
	"github.com/dootask/catalog/internal/service"
)

func setupTestEnv(t *testing.T) (*service.Service, string) {
	t.Helper()
	dir := t.TempDir()
	sqlDB, err := db.Open(dir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := seed.EnsureSeed(sqlDB, dir, false); err != nil {
		t.Fatalf("seed: %v", err)
	}
	cfg := &config.Config{
		DataDir:        dir,
		DefaultLocale:  "zh-CN",
		MaxUploadBytes: 20 * 1024 * 1024,
		WorkspaceQuota: 2 * 1024 * 1024 * 1024,
		Version:        "0.1.0",
	}
	return service.New(sqlDB, cfg), dir
}

func userLinYue() *model.User {
	return &model.User{ID: 9001, Nickname: "林悦", WorkspaceID: "default", DomainID: "default", Roles: []string{"editor", "exporter"}}
}

func userSongQiao() *model.User {
	return &model.User{ID: 9002, Nickname: "宋乔", WorkspaceID: "default", DomainID: "default", Roles: []string{"translator"}}
}

func userYeCen() *model.User {
	return &model.User{ID: 9003, Nickname: "叶岑", WorkspaceID: "default", DomainID: "default", Roles: []string{"reviewer", "admin", "exporter"}, IsAdmin: true}
}

func userViewerOnly() *model.User {
	return &model.User{ID: 9999, Nickname: "受限访客", WorkspaceID: "default", DomainID: "default", Roles: []string{"viewer"}}
}

func makePNGBytes(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.SetRGBA(0, 0, color.RGBA{100, 180, 120, 255})
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

// CA-01: Generate 4 combinations once; duplicate CSV import stays 4; concurrent same-combo creation only 1 succeeds;
// leading zeros on style_code 000012 and barcode 0691234567898 are strictly preserved.
func TestCA01_VariantsConcurrencyImportAndLeadingZeros(t *testing.T) {
	svc, _ := setupTestEnv(t)
	lin := userLinYue()

	// Create a new product and generate 4 combinations atomically
	prod, err := svc.CreateProductDraft(lin, service.CreateProductInput{
		Code:       "SPU-TEST-001",
		StyleCode:  "000012",
		Title:      "测试轻旅保温杯",
		Brand:      "栖物家居",
		CategoryID: "cat_thermos",
	}, "req-ca01-1")
	if err != nil {
		t.Fatalf("create product: %v", err)
	}
	if prod.StyleCode != "000012" {
		t.Fatalf("expected leading zero style_code 000012, got %q", prod.StyleCode)
	}

	axes := []model.SpecAxis{
		{Code: "color", Name: "颜色", Values: []string{"砂白", "松绿"}},
		{Code: "capacity", Name: "容量", Values: []string{"350ml", "500ml"}},
	}
	skus, err := svc.CommitProductVariants(lin, prod.ID, service.VariantSpecInput{
		Axes:        axes,
		SKUCodeBase: "TCUP",
	}, "req-ca01-2")
	if err != nil {
		t.Fatalf("commit 4 variants: %v", err)
	}
	if len(skus) != 4 {
		t.Fatalf("expected 4 SKUs, got %d", len(skus))
	}

	// Re-import the same 4 SKUs via CSV (with UTF-8 BOM & leading-zero barcode/style_code) -> count remains 4
	csvData := "\uFEFFsource_key,product_code,style_code,title,brand,category_code,sku_code,color,capacity,barcode,title_en,material_zh,material_en,ref_price\n" +
		"k1,SPU-CUP-001,000012,轻旅保温杯,栖物家居,CAT-THERMOS,CUP-W-350,砂白,350ml,0691234567898,Light Travel Tumbler - Sand White 350ml,316食品级不锈钢,316 Food-Grade Stainless Steel,129.00\n" +
		"k2,SPU-CUP-001,000012,轻旅保温杯,栖物家居,CAT-THERMOS,CUP-W-500,砂白,500ml,0691234567904,Light Travel Tumbler - Sand White 500ml,316食品级不锈钢,316 Food-Grade Stainless Steel,149.00\n" +
		"k3,SPU-CUP-001,000012,轻旅保温杯,栖物家居,CAT-THERMOS,CUP-G-350,松绿,350ml,0691234567911,Light Travel Tumbler - Pine Green 350ml,316食品级不锈钢,316 Food-Grade Stainless Steel,129.00\n" +
		"k4,SPU-CUP-001,000012,轻旅保温杯,栖物家居,CAT-THERMOS,CUP-G-500,松绿,500ml,0691234567928,Light Travel Tumbler - Pine Green 500ml,316食品级不锈钢,316 Food-Grade Stainless Steel,149.00\n"

	imp, err := svc.PreviewImport(lin, service.ImportPreviewInput{Filename: "cup.csv", CSVData: csvData})
	if err != nil {
		t.Fatalf("preview import: %v", err)
	}
	if imp.ErrorRows != 0 || imp.ValidRows != 4 {
		t.Fatalf("expected 4 valid rows and 0 errors, got valid=%d err=%d", imp.ValidRows, imp.ErrorRows)
	}
	committed, err := svc.CommitImport(lin, imp.ID, "req-ca01-3")
	if err != nil {
		t.Fatalf("commit import: %v", err)
	}
	if committed.CreatedCount != 0 || committed.UpdatedCount != 4 {
		t.Fatalf("duplicate import should update 4 and create 0, got created=%d updated=%d", committed.CreatedCount, committed.UpdatedCount)
	}
	detail, err := svc.GetProductDetail(lin, "prd_cup_001", "")
	if err != nil {
		t.Fatalf("get seeded cup: %v", err)
	}
	if len(detail.SKUs) != 4 {
		t.Fatalf("expected 4 SKUs after re-import, got %d", len(detail.SKUs))
	}
	if detail.Product.StyleCode != "000012" {
		t.Fatalf("style_code lost leading zeros: %q", detail.Product.StyleCode)
	}
	foundBarcode := false
	for _, sk := range detail.SKUs {
		if sk.SKUCode == "CUP-W-350" && sk.Barcode == "0691234567898" {
			foundBarcode = true
		}
	}
	if !foundBarcode {
		t.Fatalf("expected CUP-W-350 barcode 0691234567898 with leading zero preserved")
	}

	// Concurrent creation of identical combination: exactly 1 succeeds, others get 409 conflict
	var wg sync.WaitGroup
	successes := 0
	conflicts := 0
	var mu sync.Mutex
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			_, cErr := svc.CreateSingleSKU(lin, prod.ID, service.CreateSKUInput{
				SKUCode:      "TCUP-CONC-750",
				VariantAttrs: map[string]string{"color": "曜黑", "capacity": "750ml"},
				Barcode:      "0694234567899",
			}, "req-conc")
			mu.Lock()
			defer mu.Unlock()
			if cErr == nil {
				successes++
			} else if appErr, ok := cErr.(*service.AppError); ok && appErr.Status == http.StatusConflict {
				conflicts++
			}
		}(i)
	}
	wg.Wait()
	if successes != 1 || conflicts != 5 {
		t.Fatalf("concurrent duplicate SKU: expected 1 success and 5 conflicts, got successes=%d conflicts=%d", successes, conflicts)
	}
}

// CA-02: Missing en-US material can show zh-CN fallback in preview without counting as en-US complete;
// seeded SPU-CUP-001 satisfies 11/12 (91.67%) for EXPORT_CATALOG and blocks export pinpointing CUP-G-500 missing primary_image.
func TestCA02_LocaleFallbackAndExactCompletenessDenominator(t *testing.T) {
	svc, _ := setupTestEnv(t)
	lin := userLinYue()
	ye := userYeCen()

	// 1. Seeded SPU-CUP-001 has 4 SKUs, EXPORT_CATALOG requires 3 items/SKU = 12 items.
	// Only CUP-G-500 lacks primary image -> 11 / 12 = 91.67% (9167), blocking=1!
	vr, err := svc.ValidateProduct(lin, "prd_cup_001", service.ValidateProductInput{ChannelCode: "EXPORT_CATALOG"})
	if err != nil {
		t.Fatalf("validate SPU-CUP-001: %v", err)
	}
	if vr.TotalCount != 12 || vr.SatisfiedCount != 11 || vr.CompletenessScaled != 9167 {
		t.Fatalf("expected 11/12 (9167 / 91.67%%), got %d/%d (%d)", vr.SatisfiedCount, vr.TotalCount, vr.CompletenessScaled)
	}
	if vr.Pass || vr.BlockingCount != 1 {
		t.Fatalf("expected pass=false blocking=1, got pass=%v blocking=%d", vr.Pass, vr.BlockingCount)
	}
	if len(vr.Issues) != 1 || vr.Issues[0].SKUCode != "CUP-G-500" || vr.Issues[0].Code != "missing_primary_image" {
		t.Fatalf("expected pinpoint issue for CUP-G-500 missing_primary_image, got %+v", vr.Issues)
	}

	// 2. Remove en-US material from CUP-W-350 -> preview_locale=en-US shows zh-CN fallback,
	//    but completeness drops to 10/12 (83.33%)!
	_, err = svc.SaveProductLocaleDraft(userSongQiao(), "prd_cup_001", "en-US", service.SaveLocaleInput{
		Title:             "Light Travel Insulated Tumbler",
		Subtitle:          "316 Stainless",
		DescriptionHTML:   "<p>Clean text</p><script>alert(1)</script>",
		TranslationStatus: "draft",
		SKUValues: []struct {
			SKUID    string `json:"sku_id"`
			AttrCode string `json:"attr_code"`
			Value    any    `json:"value"`
		}{
			{SKUID: "sku_cup_w350", AttrCode: "material", Value: ""},
		},
	}, "req-ca02-loc")
	if err != nil {
		t.Fatalf("save locale draft: %v", err)
	}

	detail, err := svc.GetProductDetail(lin, "prd_cup_001", "en-US")
	if err != nil {
		t.Fatalf("get detail with preview_locale: %v", err)
	}
	// Verify script tag was sanitized
	for _, pl := range detail.Locales {
		if pl.Locale == "en-US" && strings.Contains(pl.DescriptionHTML, "<script") {
			t.Fatalf("XSS script tag was not sanitized: %s", pl.DescriptionHTML)
		}
	}
	// Verify fallback is surfaced honestly in preview_locale=en-US
	foundFallback := false
	for _, sk := range detail.SKUs {
		if sk.ID == "sku_cup_w350" {
			for _, av := range sk.Values {
				if av.AttrCode == "material" && av.Locale == "en-US" && av.IsFallback && av.FallbackLocale == "zh-CN" {
					foundFallback = true
				}
			}
		}
	}
	if !foundFallback {
		t.Fatalf("expected honest zh-CN fallback value in en-US preview when en-US material is empty")
	}

	// Completeness must NOT count fallback -> drops from 11/12 to 10/12 (8333)
	vr2, err := svc.ValidateProduct(lin, "prd_cup_001", service.ValidateProductInput{ChannelCode: "EXPORT_CATALOG"})
	if err != nil {
		t.Fatalf("validate after clearing en-US material: %v", err)
	}
	if vr2.SatisfiedCount != 10 || vr2.TotalCount != 12 || vr2.CompletenessScaled != 8333 {
		t.Fatalf("fallback must NOT inflate completeness: expected 10/12 (8333), got %d/%d (%d)", vr2.SatisfiedCount, vr2.TotalCount, vr2.CompletenessScaled)
	}

	// Attempting to export after publish is still blocked for EXPORT_CATALOG due to missing primary image & material
	rev, err := svc.SubmitProductRevision(lin, "prd_cup_001", "submit v1", "req-ca02-sub")
	if err != nil {
		t.Fatalf("submit: %v", err)
	}
	_, err = svc.ReviewProductRevision(ye, rev.ID, service.ReviewRevisionInput{Decision: "approve", Note: "ok"}, "req-ca02-rev")
	if err != nil {
		t.Fatalf("review: %v", err)
	}
	_, err = svc.PublishProductRevision(ye, rev.ID, 0, "req-ca02-pub")
	if err != nil {
		t.Fatalf("publish: %v", err)
	}
	_, expErr := svc.CreateChannelExport(lin, service.ExportRequestInput{
		ProductID:   "prd_cup_001",
		RevisionID:  rev.ID,
		ChannelCode: "EXPORT_CATALOG",
		Format:      "json",
	}, "", "req-ca02-exp")
	if expErr == nil {
		t.Fatalf("expected channel export to be blocked when SKU primary image/en material is missing")
	}
}

// CA-03: Independent review separation (author cannot self-review); after publishing v1 and exporting,
// subsequent draft edits do NOT mutate exported v1 JSON or media digests and require a new revision.
func TestCA03_IndependentReviewAndFrozenRevisionImmutability(t *testing.T) {
	svc, _ := setupTestEnv(t)
	lin := userLinYue()
	ye := userYeCen()

	// Upload missing primary image for CUP-G-500 so all 12 items pass
	fm, err := svc.UploadFile(lin, "CUP-G-500-main.png", makePNGBytes(800, 800), "req-ca03-up")
	if err != nil {
		t.Fatalf("upload png: %v", err)
	}
	_, err = svc.AssignProductMedia(lin, "prd_cup_001", []service.AssignMediaItem{
		{SKUID: "sku_cup_g500", FileID: fm.ID, Usage: "primary", Locale: "all", Position: 5, AltText: "松绿500ml主图", LicenseStatus: "valid"},
	}, false, "req-ca03-med")
	if err != nil {
		t.Fatalf("assign media: %v", err)
	}

	// 林悦 submits v1
	rev1, err := svc.SubmitProductRevision(lin, "prd_cup_001", "第一版送审", "req-ca03-sub")
	if err != nil {
		t.Fatalf("submit v1: %v", err)
	}

	// Author 林悦 tries to self-review -> MUST fail 403 self_review_forbidden
	linAsRev := &model.User{ID: 9001, Nickname: "林悦", WorkspaceID: "default", DomainID: "default", Roles: []string{"editor", "reviewer"}}
	_, selfErr := svc.ReviewProductRevision(linAsRev, rev1.ID, service.ReviewRevisionInput{Decision: "approve"}, "req-ca03-self")
	if selfErr == nil {
		t.Fatalf("author must NOT be allowed to self-review")
	}
	if appErr, ok := selfErr.(*service.AppError); !ok || appErr.Code != "self_review_forbidden" {
		t.Fatalf("expected self_review_forbidden, got %v", selfErr)
	}

	// Independent reviewer 叶岑 approves & publishes v1
	_, err = svc.ReviewProductRevision(ye, rev1.ID, service.ReviewRevisionInput{Decision: "approve", Note: "审核通过"}, "req-ca03-app")
	if err != nil {
		t.Fatalf("ye review: %v", err)
	}
	pub1, err := svc.PublishProductRevision(ye, rev1.ID, 0, "req-ca03-pub")
	if err != nil {
		t.Fatalf("publish v1: %v", err)
	}
	if pub1.Status != "published" {
		t.Fatalf("expected published, got %s", pub1.Status)
	}

	// Export v1 as JSON
	exp1, err := svc.CreateChannelExport(lin, service.ExportRequestInput{
		ProductID:   "prd_cup_001",
		RevisionID:  pub1.ID,
		ChannelCode: "EXPORT_CATALOG",
		Format:      "json",
	}, "exp-ca03-v1", "req-ca03-exp")
	if err != nil {
		t.Fatalf("export v1: %v", err)
	}
	fpath1, _, err := svc.GetFileForDownload(lin, exp1.FileID)
	if err != nil {
		t.Fatalf("get export file: %v", err)
	}
	bytesBefore, err := os.ReadFile(fpath1)
	if err != nil {
		t.Fatalf("read export file: %v", err)
	}
	shaBefore := exp1.Manifest["file_sha256"]

	// 林悦 edits draft title/description after v1 is published
	newTitle := "轻旅保温杯（容量升级描述草稿）"
	_, err = svc.UpdateProductDraft(lin, "prd_cup_001", service.UpdateProductInput{
		Title: &newTitle,
	}, "req-ca03-edit")
	if err != nil {
		t.Fatalf("edit draft after publish: %v", err)
	}

	// Verify already-exported v1 JSON and digests are completely UNCHANGED
	bytesAfter, _ := os.ReadFile(fpath1)
	if !bytes.Equal(bytesBefore, bytesAfter) {
		t.Fatalf("exported v1 package was mutated by subsequent draft edit!")
	}
	exp1Reload, _ := svc.GetChannelExport(lin, exp1.ID)
	if exp1Reload.Manifest["file_sha256"] != shaBefore {
		t.Fatalf("v1 manifest sha changed!")
	}
	// Verify v1 frozen content still has original title, not the draft edit
	var exportedPkg map[string]any
	_ = json.Unmarshal(bytesAfter, &exportedPkg)
	items := exportedPkg["items"].([]any)
	firstItem := items[0].(map[string]any)
	if firstItem["title_zh"] == newTitle {
		t.Fatalf("frozen export leaked draft edit title")
	}
}

// CA-04: Expired media license allows base product editing, but blocks channel export & public share pinpointing the asset;
// unauthorized viewer cannot probe unpublished products via product detail or file download.
func TestCA04_ExpiredLicenseBlocksDistributionAndScopeIsolation(t *testing.T) {
	svc, _ := setupTestEnv(t)
	lin := userLinYue()
	ye := userYeCen()
	viewer := userViewerOnly()

	// Base editing on SPU-BOX-003 (which has expired license media) MUST succeed
	updatedTitle := "竹盖玻璃保鲜盒（草稿更新）"
	_, err := svc.UpdateProductDraft(lin, "prd_box_003", service.UpdateProductInput{Title: &updatedTitle}, "req-ca04-edit")
	if err != nil {
		t.Fatalf("base draft edit with expired media should be allowed: %v", err)
	}

	// Submit, approve, publish SPU-BOX-003 to test distribution blocking
	rev, err := svc.SubmitProductRevision(lin, "prd_box_003", "submit", "req-ca04-sub")
	if err != nil {
		t.Fatalf("submit box: %v", err)
	}
	_, err = svc.ReviewProductRevision(ye, rev.ID, service.ReviewRevisionInput{Decision: "approve"}, "req-ca04-app")
	if err != nil {
		t.Fatalf("approve box: %v", err)
	}
	_, err = svc.PublishProductRevision(ye, rev.ID, 0, "req-ca04-pub")
	if err != nil {
		t.Fatalf("publish box: %v", err)
	}

	// Channel export MUST be blocked and pinpoint the expired asset
	prev, err := svc.PreviewChannelExport(lin, service.ExportRequestInput{
		ProductID:   "prd_box_003",
		RevisionID:  rev.ID,
		ChannelCode: "SELF_MALL",
		Format:      "json",
	})
	if err != nil {
		t.Fatalf("preview export: %v", err)
	}
	if prev.CanExport {
		t.Fatalf("expected export blocked by expired media license")
	}
	foundLicIssue := false
	for _, iss := range prev.Validation.Issues {
		if iss.Code == "media_license_invalid" && iss.MediaID == "med_box_640_exp" {
			foundLicIssue = true
		}
	}
	if !foundLicIssue {
		t.Fatalf("expected pinpoint media_license_invalid for med_box_640_exp, got %+v", prev.Validation.Issues)
	}

	// Public share creation MUST also be blocked by expired media license
	_, shareErr := svc.CreateProductShare(lin, rev.ID, service.CreateShareInput{Title: "bad share"}, "req-ca04-shr")
	if shareErr == nil {
		t.Fatalf("expected public share blocked when media license is expired")
	}

	// Unauthorized viewer cannot probe unpublished product prd_cup_001 via GetProductDetail or file download (neutral 404)
	_, probeErr := svc.GetProductDetail(viewer, "prd_cup_001", "")
	if probeErr == nil {
		t.Fatalf("unauthorized viewer must not read unpublished product")
	}
	if appErr, ok := probeErr.(*service.AppError); !ok || appErr.Status != http.StatusNotFound {
		t.Fatalf("expected neutral 404 for unpublished product probe, got %v", probeErr)
	}
	_, _, dlErr := svc.GetFileForDownload(viewer, "fil_cup_w350")
	if dlErr == nil {
		t.Fatalf("unauthorized viewer must not download file attached only to unpublished product")
	}
	// Viewer listProducts also excludes unpublished prd_cup_001
	vProds, _ := svc.ListProducts(viewer, service.ProductListFilter{Limit: 50})
	for _, p := range vProds {
		if p.ID == "prd_cup_001" {
			t.Fatalf("unauthorized viewer listProducts leaked unpublished prd_cup_001")
		}
	}
}

// CA-05: Export job restart resumes cleanly without duplicating package; ready export without receipt
// shows pending_receipt (never listed/accepted); partial SKU rejection allows targeted re-export of rejected SKU only.
func TestCA05_ExportJobResumeReceiptsAndPartialReexport(t *testing.T) {
	svc, _ := setupTestEnv(t)
	lin := userLinYue()

	// Export published prd_mug_002 (2 SKUs: MUG-IV-320, MUG-CL-320) as ZIP
	exp, err := svc.CreateChannelExport(lin, service.ExportRequestInput{
		ProductID:   "prd_mug_002",
		RevisionID:  "rev_mug_v1",
		ChannelCode: "SELF_MALL",
		Format:      "zip",
	}, "dedup-ca05-mug", "req-ca05-exp")
	if err != nil {
		t.Fatalf("create zip export: %v", err)
	}
	if exp.Status != "ready" {
		t.Fatalf("expected ready, got %s", exp.Status)
	}
	// Ready without receipt must NEVER show accepted/listed
	if exp.PlatformStatus != "pending_receipt" {
		t.Fatalf("expected platform_status=pending_receipt before receipt recorded, got %s", exp.PlatformStatus)
	}

	// Re-running ExecuteExportJob on completed job or duplicate dedupKey must NOT create duplicate packages
	if err := svc.ExecuteExportJob(exp.JobID); err != nil {
		t.Fatalf("re-run completed job: %v", err)
	}
	expReplay, err := svc.CreateChannelExport(lin, service.ExportRequestInput{
		ProductID:   "prd_mug_002",
		RevisionID:  "rev_mug_v1",
		ChannelCode: "SELF_MALL",
		Format:      "zip",
	}, "dedup-ca05-mug", "req-ca05-exp2")
	if err != nil {
		t.Fatalf("replay dedup export: %v", err)
	}
	if expReplay.ID != exp.ID || expReplay.FileID != exp.FileID {
		t.Fatalf("dedup export created duplicate package: %s vs %s", expReplay.ID, exp.ID)
	}

	// Record partial platform receipt rejecting MUG-CL-320
	rc, err := svc.RecordChannelReceipt(lin, exp.ID, service.RecordReceiptInput{
		ExternalBatch: "MALL-BATCH-202701",
		Status:        "partial",
		AcceptedSKUs:  []string{"MUG-IV-320"},
		RejectedSKUs:  []string{"MUG-CL-320"},
		Reason:        "MUG-CL-320 需重新核对条码标签",
	}, "req-ca05-rcp")
	if err != nil {
		t.Fatalf("record partial receipt: %v", err)
	}
	if rc.Status != "partial" {
		t.Fatalf("expected partial receipt, got %s", rc.Status)
	}

	// Targeted re-export for ONLY the rejected SKU MUG-CL-320
	fixExp, err := svc.CreateChannelExport(lin, service.ExportRequestInput{
		ProductID:   "prd_mug_002",
		RevisionID:  "rev_mug_v1",
		ChannelCode: "SELF_MALL",
		Format:      "csv",
		SKUFilter:   []string{"MUG-CL-320"},
	}, "dedup-ca05-fix", "req-ca05-fix")
	if err != nil {
		t.Fatalf("targeted re-export: %v", err)
	}
	if int(fixExp.Manifest["sku_count"].(float64)) != 1 {
		t.Fatalf("expected targeted re-export to contain 1 SKU, got %v", fixExp.Manifest["sku_count"])
	}
	csvPath, _, _ := svc.GetFileForDownload(lin, fixExp.FileID)
	csvBytes, _ := os.ReadFile(csvPath)
	csvStr := string(csvBytes)
	if !strings.Contains(csvStr, "MUG-CL-320") || strings.Contains(csvStr, "MUG-IV-320") {
		t.Fatalf("targeted CSV export should contain only MUG-CL-320: %s", csvStr)
	}
	// Verify leading zero barcode preserved in CSV export
	if !strings.Contains(csvStr, "0692234567901") {
		t.Fatalf("CSV export lost leading-zero barcode 0692234567901: %s", csvStr)
	}
}

// CA-06: Archiving a product does NOT release its SKU codes; public share hides internal cost/notes/drafts;
// revoking a share immediately blocks both the public page and subsequent share-scoped media fetches.
func TestCA06_ArchiveKeepsSKUCodesAndPublicShareRevocation(t *testing.T) {
	svc, _ := setupTestEnv(t)
	lin := userLinYue()
	ye := userYeCen()

	// 1. Public share on published prd_mug_002 hides internal cost & procurement note
	sh, err := svc.CreateProductShare(lin, "rev_mug_v1", service.CreateShareInput{
		Title:     "经销商外部商品卡",
		ExpiresAt: time.Now().UTC().Add(24 * time.Hour).Format(time.RFC3339),
	}, "req-ca06-shr")
	if err != nil {
		t.Fatalf("create share: %v", err)
	}
	view, err := svc.GetSharedProduct(sh.RawToken, "zh-CN")
	if err != nil {
		t.Fatalf("get shared product: %v", err)
	}
	rawJSON, _ := json.Marshal(view)
	sJSON := string(rawJSON)
	if strings.Contains(sJSON, "1920") || strings.Contains(sJSON, "景德镇") || strings.Contains(sJSON, "internal_cost") || strings.Contains(sJSON, "procurement_note") {
		t.Fatalf("public share leaked internal cost or procurement note: %s", sJSON)
	}
	if len(view.Media) == 0 {
		t.Fatalf("expected share-scoped media items")
	}
	mediaID := view.Media[0].ID

	// Share-scoped media fetch succeeds before revocation
	mpath, _, err := svc.GetSharedProductMedia(sh.RawToken, mediaID)
	if err != nil || filepath.Base(mpath) == "" {
		t.Fatalf("expected shared media fetch to succeed before revoke: %v", err)
	}

	// Revoke share -> IMMEDIATELY rejects both page and media fetch!
	if err := svc.RevokeProductShare(lin, sh.ID, "req-ca06-rev"); err != nil {
		t.Fatalf("revoke share: %v", err)
	}
	if _, err := svc.GetSharedProduct(sh.RawToken, "zh-CN"); err == nil {
		t.Fatalf("revoked share page must be rejected immediately")
	}
	if _, _, err := svc.GetSharedProductMedia(sh.RawToken, mediaID); err == nil {
		t.Fatalf("revoked share media fetch must be rejected immediately even on already-open page")
	}

	// 2. Archive prd_mug_002 -> SKU code MUG-IV-320 must remain permanently reserved!
	arch, err := svc.ArchiveProduct(ye, "prd_mug_002", "季节停产归档", "req-ca06-arch")
	if err != nil {
		t.Fatalf("archive product: %v", err)
	}
	if arch.Status != "archived" {
		t.Fatalf("expected archived, got %s", arch.Status)
	}
	_, reuseErr := svc.CreateSingleSKU(lin, "prd_cup_001", service.CreateSKUInput{
		SKUCode:      "MUG-IV-320",
		VariantAttrs: map[string]string{"color": "曜黑", "capacity": "320ml"},
	}, "req-ca06-reuse")
	if reuseErr == nil {
		t.Fatalf("archived SKU code MUG-IV-320 must NOT be released for reuse")
	}
}

// Extra governance tests: category cycle prevention, attribute type migration precheck, AI restrictions, CSV formula defense.
func TestGovernanceInvariants(t *testing.T) {
	svc, _ := setupTestEnv(t)
	ye := userYeCen()

	// Category cycle detection: cat_drinkware cannot have child cat_thermos as parent
	if _, err := svc.UpdateCategoryParent(ye, "cat_drinkware", "cat_thermos", 1, "req-cyc"); err == nil {
		t.Fatalf("expected category cycle error")
	}

	// Attribute type change requires migration_confirm=true + new constraint_version
	if _, err := svc.CreateAttribute(ye, service.CreateAttributeInput{
		Code: "weight_g", Name: "净重", Type: "text",
	}, "req-attr-bad"); err == nil {
		t.Fatalf("expected type_migration_required when changing number to text without confirmation")
	}
	v2, err := svc.CreateAttribute(ye, service.CreateAttributeInput{
		Code: "weight_g", Name: "净重", Type: "text", MigrationConfirm: true,
	}, "req-attr-ok")
	if err != nil || v2.ConstraintVersion != 2 {
		t.Fatalf("expected constraint_version=2 on confirmed migration, got err=%v v=%+v", err, v2)
	}

	// CSV formula injection defense
	if got := service.SanitizeCSVCell("=CMD|' /C calc'!A0"); !strings.HasPrefix(got, "'=") {
		t.Fatalf("expected formula prefix escape, got %q", got)
	}
	if got := service.SanitizeCSVCell("0691234567898"); got != "0691234567898" {
		t.Fatalf("leading zero barcode should stay clean: %q", got)
	}
}
