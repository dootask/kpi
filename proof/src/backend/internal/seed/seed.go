package seed

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"time"

	"github.com/dootask/proof/internal/model"
	"github.com/google/uuid"
)

// SeedIfEmpty populates realistic sample proofing projects, versioned PNG posters (v1 & v2),
// a 2-page PDF with 90° rotation on page 2, review rounds, internal/external annotations,
// and standard round templates when the database is empty.
func SeedIfEmpty(sqlDB *sql.DB, dataDir string) error {
	var count int
	if err := sqlDB.QueryRow(`SELECT COUNT(1) FROM projects`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	ts := func(offset time.Duration) string {
		return now.Add(offset).Format(time.RFC3339)
	}

	// 1. Round Templates
	tplStages1, _ := json.Marshal([]model.RoundStageTemplate{
		{Name: "Internal Creative Check", Stage: "internal", DueHours: 24, RequireAll: true},
		{Name: "Client Final Sign-Off", Stage: "external", DueHours: 48, RequireAll: true},
	})
	tplStages2, _ := json.Marshal([]model.RoundStageTemplate{
		{Name: "Brand & Legal Compliance", Stage: "internal", DueHours: 12, RequireAll: true},
	})
	_, _ = sqlDB.Exec(
		`INSERT INTO round_templates (id, name, description, stages_json, is_active, version, created_by, created_at) VALUES
		 (?, 'Standard Two-Stage (Internal -> External)', 'Internal review clears blocking issues before opening external guest sign-off.', ?, 1, 1, 0, ?),
		 (?, 'Fast Internal Compliance', 'Single-stage internal approval for rapid social and print revisions.', ?, 1, 1, 0, ?)`,
		uuid.NewString(), string(tplStages1), ts(-72*time.Hour),
		uuid.NewString(), string(tplStages2), ts(-72*time.Hour),
	)

	// 2. Sample Project
	projID := "proj-demo-campaign"
	_, err := sqlDB.Exec(
		`INSERT INTO projects (id, code, name, description, owner_id, owner_name, department_ids_json,
		 watermark_enabled, watermark_text, download_policy, storage_quota_mb, status, created_at, updated_at)
		 VALUES (?, 'PRF-2026-001', 'Q4 Brand Launch Campaign', 'Key visuals, print brochure layouts, and motion cutdowns for the seasonal product launch.',
		 1, 'Creative Lead', '[]', 1, 'CONFIDENTIAL · REVIEW ONLY', 'internal_only', 2048, 'active', ?, ?)`,
		projID, ts(-48*time.Hour), ts(-1*time.Hour),
	)
	if err != nil {
		return err
	}

	// Folders
	fKeyVisual := "fld-key-visuals"
	fBrochure := "fld-print-brochures"
	_, _ = sqlDB.Exec(
		`INSERT INTO folders (id, project_id, parent_id, name, sort_order, created_at) VALUES
		 (?, ?, '', 'Key Visuals', 1, ?),
		 (?, ?, '', 'Print & PDF Layouts', 2, ?)`,
		fKeyVisual, projID, ts(-47*time.Hour),
		fBrochure, projID, ts(-47*time.Hour),
	)

	// 3. Generate real valid PNG files for v1 and v2 (with visible color/layout differences for overlay & side-by-side comparison)
	v1Key, v1Size, v1SHA, err := writeSamplePoster(dataDir, "hero-v1.png", false)
	if err != nil {
		return err
	}
	v2Key, v2Size, v2SHA, err := writeSamplePoster(dataDir, "hero-v2.png", true)
	if err != nil {
		return err
	}

	assetPosterID := "ast-hero-banner"
	_, _ = sqlDB.Exec(
		`INSERT INTO assets (id, code, project_id, folder_id, name, normalized_name, media_kind, latest_version_num, status, created_by, created_by_name, created_at, updated_at)
		 VALUES (?, 'AST-0001', ?, ?, 'Hero Launch Banner', 'hero launch banner', 'image', 2, 'in_review', 1, 'Studio Designer', ?, ?)`,
		assetPosterID, projID, fKeyVisual, ts(-36*time.Hour), ts(-2*time.Hour),
	)

	ver1ID := "ver-hero-v1"
	ver2ID := "ver-hero-v2"
	_, _ = sqlDB.Exec(
		`INSERT INTO versions (id, asset_id, version_num, file_key, original_filename, mime_type, media_kind,
		 size_bytes, sha256, width, height, duration_ms, page_count, pdf_meta_json, status, uploaded_by, uploaded_by_name, notes, created_at)
		 VALUES
		 (?, ?, 1, ?, 'hero_launch_banner_v1.png', 'image/png', 'image', ?, ?, 1200, 750, 0, 1, '[]', 'changes_requested', 1, 'Studio Designer', 'Initial concept draft', ?),
		 (?, ?, 2, ?, 'hero_launch_banner_v2.png', 'image/png', 'image', ?, ?, 1200, 750, 0, 1, '[]', 'in_review', 1, 'Studio Designer', 'Refined accent palette and CTA spacing per v1 feedback', ?)`,
		ver1ID, assetPosterID, v1Key, v1Size, v1SHA, ts(-30*time.Hour),
		ver2ID, assetPosterID, v2Key, v2Size, v2SHA, ts(-4*time.Hour),
	)

	// 4. Generate a genuine 2-page PDF with page 2 rotated 90° (/Rotate 90)
	pdfKey, pdfSize, pdfSHA, err := writeSampleRotatedPDF(dataDir, "product-brochure-v1.pdf")
	if err != nil {
		return err
	}
	assetPDFID := "ast-brochure-pdf"
	_, _ = sqlDB.Exec(
		`INSERT INTO assets (id, code, project_id, folder_id, name, normalized_name, media_kind, latest_version_num, status, created_by, created_by_name, created_at, updated_at)
		 VALUES (?, 'AST-0002', ?, ?, 'Product Brochure Spread', 'product brochure spread', 'pdf', 1, 'in_review', 1, 'Layout Designer', ?, ?)`,
		assetPDFID, projID, fBrochure, ts(-20*time.Hour), ts(-3*time.Hour),
	)
	verPDFID := "ver-brochure-v1"
	pdfMeta, _ := json.Marshal([]model.PDFPageMeta{
		{Page: 1, Width: 595, Height: 842, Rotation: 0, CropBox: [4]float64{0, 0, 595, 842}},
		{Page: 2, Width: 842, Height: 595, Rotation: 90, CropBox: [4]float64{0, 0, 595, 842}},
	})
	_, _ = sqlDB.Exec(
		`INSERT INTO versions (id, asset_id, version_num, file_key, original_filename, mime_type, media_kind,
		 size_bytes, sha256, width, height, duration_ms, page_count, pdf_meta_json, status, uploaded_by, uploaded_by_name, notes, created_at)
		 VALUES (?, ?, 1, ?, 'product_brochure_v1.pdf', 'application/pdf', 'pdf', ?, ?, 595, 842, 0, 2, ?, 'in_review', 1, 'Layout Designer', 'Cover (portrait) + landscape spec spread (rotated 90°)', ?)`,
		verPDFID, assetPDFID, pdfKey, pdfSize, pdfSHA, string(pdfMeta), ts(-18*time.Hour),
	)

	// 5. Sample Review Rounds
	round1ID := "rnd-hero-v2-internal"
	round2ID := "rnd-brochure-v1-internal"
	_, _ = sqlDB.Exec(
		`INSERT INTO review_rounds (id, code, project_id, asset_id, version_id, version_num, name, stage, stage_order, due_at, status, external_summary, created_by, created_at, updated_at)
		 VALUES
		 (?, 'RND-0001', ?, ?, ?, 2, 'Internal Design & Copy Check', 'internal', 1, ?, 'in_review', 'Updated hero visual for final brand review.', 1, ?, ?),
		 (?, 'RND-0002', ?, ?, ?, 1, 'Print Bleed & Spec Spread Sign-off', 'internal', 1, ?, 'in_review', 'Verify rotated landscape spec sheet margins.', 1, ?, ?)`,
		round1ID, projID, assetPosterID, ver2ID, ts(24*time.Hour), ts(-4*time.Hour), ts(-1*time.Hour),
		round2ID, projID, assetPDFID, verPDFID, ts(48*time.Hour), ts(-16*time.Hour), ts(-3*time.Hour),
	)

	_, _ = sqlDB.Exec(
		`INSERT INTO reviewers (id, round_id, user_id, nickname, role, is_required, decision, created_at)
		 VALUES
		 (?, ?, 1, 'Creative Lead', 'project_lead', 1, 'pending', ?),
		 (?, ?, 2, 'Brand Reviewer', 'internal_reviewer', 1, 'pending', ?)`,
		uuid.NewString(), round1ID, ts(-4*time.Hour),
		uuid.NewString(), round2ID, ts(-16*time.Hour),
	)

	// 6. Sample Annotations (both external & internal to demonstrate strict external isolation)
	ann1ID := "ann-hero-v2-1"
	ann2ID := "ann-hero-v2-2"
	ann3ID := "ann-pdf-p2-1"
	_, _ = sqlDB.Exec(
		`INSERT INTO annotations (id, asset_id, version_id, round_id, number, author_id, author_name, is_guest_author,
		 visibility, shape_type, page_num, x, y, w, h, points_json, pdf_rotation, pdf_crop_box_json,
		 body, status, is_blocking, assignee_id, assignee_name, created_at, updated_at)
		 VALUES
		 (?, ?, ?, ?, 1, 1, 'Creative Lead', 0, 'external', 'rect', 1, 0.14, 0.22, 0.34, 0.18, '[]', 0, '[]',
		  'Increase contrast on the primary headline block for mobile legibility.', 'open', 1, 1, 'Studio Designer', ?, ?),
		 (?, ?, ?, ?, 2, 1, 'Creative Lead', 0, 'internal', 'point', 1, 0.68, 0.54, 0, 0, '[]', 0, '[]',
		  '[Internal Only] Legal check pending on footnote pricing disclaimer before sharing externally.', 'open', 0, 2, 'Brand Reviewer', ?, ?),
		 (?, ?, ?, ?, 1, 1, 'Layout Reviewer', 0, 'external', 'arrow', 2, 0.32, 0.44, 0.18, 0.12, '[{"x":0.32,"y":0.44},{"x":0.50,"y":0.56}]', 90, '[0,0,595,842]',
		  'Check 90° rotated landscape spread margin alignment along the spec table.', 'open', 0, 1, 'Layout Designer', ?, ?)`,
		ann1ID, assetPosterID, ver2ID, round1ID, ts(-3*time.Hour), ts(-3*time.Hour),
		ann2ID, assetPosterID, ver2ID, round1ID, ts(-2*time.Hour), ts(-2*time.Hour),
		ann3ID, assetPDFID, verPDFID, round2ID, ts(-5*time.Hour), ts(-5*time.Hour),
	)

	_, _ = sqlDB.Exec(
		`INSERT INTO annotation_replies (id, annotation_id, author_id, author_name, is_guest_author, body, mentions_json, created_at)
		 VALUES (?, ?, 1, 'Studio Designer', 0, 'Adjusted headline weight and raised background scrim by 15% in v2; please confirm.', '[]', ?)`,
		uuid.NewString(), ann1ID, ts(-90*time.Minute),
	)

	return nil
}

func writeSamplePoster(dataDir, key string, isV2 bool) (string, int64, string, error) {
	w, h := 1200, 750
	img := image.NewRGBA(image.Rect(0, 0, w, h))

	bgTop := color.RGBA{18, 42, 56, 255}
	bgBot := color.RGBA{15, 118, 110, 255}
	accent := color.RGBA{132, 197, 106, 255}
	if isV2 {
		bgTop = color.RGBA{15, 32, 48, 255}
		bgBot = color.RGBA{20, 134, 114, 255}
		accent = color.RGBA{163, 224, 132, 255}
	}

	// Smooth vertical backdrop gradient
	for y := 0; y < h; y++ {
		t := float64(y) / float64(h-1)
		r := uint8(float64(bgTop.R)*(1-t) + float64(bgBot.R)*t)
		g := uint8(float64(bgTop.G)*(1-t) + float64(bgBot.G)*t)
		b := uint8(float64(bgTop.B)*(1-t) + float64(bgBot.B)*t)
		rowCol := color.RGBA{r, g, b, 255}
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, rowCol)
		}
	}

	// Left headline card block
	cardRect := image.Rect(110, 140, 620, 420)
	if isV2 {
		cardRect = image.Rect(110, 130, 640, 430)
	}
	draw.Draw(img, cardRect, &image.Uniform{color.RGBA{255, 255, 255, 240}}, image.Point{}, draw.Src)

	// Accent headline stripes inside card
	draw.Draw(img, image.Rect(150, 185, 520, 225), &image.Uniform{bgTop}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(150, 248, 460, 276), &image.Uniform{color.RGBA{84, 102, 118, 255}}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(150, 325, 340, 378), &image.Uniform{accent}, image.Point{}, draw.Src)

	// Right visual showcase panels (slightly shifted in v2 so overlay comparison pops)
	offsetX := 0
	if isV2 {
		offsetX = 24
	}
	draw.Draw(img, image.Rect(700+offsetX, 140, 1070+offsetX, 390), &image.Uniform{color.RGBA{244, 247, 245, 255}}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(735+offsetX, 175, 1035+offsetX, 355), &image.Uniform{accent}, image.Point{}, draw.Src)

	// Bottom badge strip
	draw.Draw(img, image.Rect(110, 500, 1080, 610), &image.Uniform{color.RGBA{255, 255, 255, 42}}, image.Point{}, draw.Over)
	draw.Draw(img, image.Rect(140, 536, 420, 574), &image.Uniform{color.RGBA{255, 255, 255, 220}}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(760, 536, 1040, 574), &image.Uniform{accent}, image.Point{}, draw.Src)

	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return "", 0, "", err
	}
	raw := buf.Bytes()
	sum := sha256.Sum256(raw)
	fullPath := filepath.Join(dataDir, "blobs", key)
	if err := os.WriteFile(fullPath, raw, 0o644); err != nil {
		return "", 0, "", err
	}
	return key, int64(len(raw)), hex.EncodeToString(sum[:]), nil
}

// writeSampleRotatedPDF builds a clean, standards-compliant 2-page PDF where Page 1 is Portrait (0°)
// and Page 2 is rotated 90° (/Rotate 90) with CropBox [0 0 595 842].
func writeSampleRotatedPDF(dataDir, key string) (string, int64, string, error) {
	p1Stream := "0.95 0.96 0.97 rg 0 0 595 842 re f " +
		"0.06 0.46 0.43 rg 48 680 499 110 re f " +
		"1 1 1 rg BT /F1 26 Tf 72 730 Td (Q4 Product Brochure - Cover Page 1) Tj ET " +
		"0.12 0.14 0.18 rg BT /F1 14 Tf 72 620 Td (Portrait 0 deg · CropBox [0 0 595 842]) Tj ET " +
		"0.52 0.77 0.42 rg 72 480 450 90 re f " +
		"0.12 0.14 0.18 rg BT /F1 13 Tf 90 520 Td (Brand Campaign Creative Proofing Sample) Tj ET"

	p2Stream := "0.97 0.98 0.99 rg 0 0 595 842 re f " +
		"0.08 0.22 0.30 rg 48 48 110 746 re f " +
		"0.52 0.77 0.42 rg 200 120 320 600 re f " +
		"0.12 0.14 0.18 rg BT /F1 18 Tf 220 420 Td (Rotated 90 deg Landscape Spec Page 2) Tj ET"

	objects := []string{
		"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
		"2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n",
		"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /CropBox [0 0 595 842] /Rotate 0 /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
		"4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /CropBox [0 0 595 842] /Rotate 90 /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>\nendobj\n",
		"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
		fmt.Sprintf("6 0 obj\n<< /Length %d >>\nstream\n%s\nendstream\nendobj\n", len(p1Stream), p1Stream),
		fmt.Sprintf("7 0 obj\n<< /Length %d >>\nstream\n%s\nendstream\nendobj\n", len(p2Stream), p2Stream),
	}

	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")
	offsets := make([]int, len(objects))
	for i, obj := range objects {
		offsets[i] = buf.Len()
		buf.WriteString(obj)
	}
	xrefOffset := buf.Len()
	buf.WriteString(fmt.Sprintf("xref\n0 %d\n0000000000 65535 f \n", len(objects)+1))
	for _, off := range offsets {
		buf.WriteString(fmt.Sprintf("%010d 00000 n \n", off))
	}
	buf.WriteString(fmt.Sprintf("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objects)+1, xrefOffset))

	raw := buf.Bytes()
	sum := sha256.Sum256(raw)
	fullPath := filepath.Join(dataDir, "blobs", key)
	if err := os.WriteFile(fullPath, raw, 0o644); err != nil {
		return "", 0, "", err
	}
	return key, int64(len(raw)), hex.EncodeToString(sum[:]), nil
}
