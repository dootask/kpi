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

	"github.com/dootask/catalog/internal/model"
)

// ---------- Channel Exports (Preview, Resumable Job, Streaming CSV/JSON/ZIP, Receipts) ----------

type ExportRequestInput struct {
	ProductID     string   `json:"product_id"`
	RevisionID    string   `json:"revision_id"`
	ChannelCode   string   `json:"channel_code"`
	RuleVersionID string   `json:"rule_version_id"`
	Format        string   `json:"format"` // csv | json | zip
	SKUFilter     []string `json:"sku_filter"`
}

type ExportPreviewResponse struct {
	ProductID     string                  `json:"product_id"`
	RevisionID    string                  `json:"revision_id"`
	RevisionNo    int                     `json:"revision_no"`
	ChannelCode   string                  `json:"channel_code"`
	RuleVersionID string                  `json:"rule_version_id"`
	RuleVersionNo int                     `json:"rule_version_no"`
	Format        string                  `json:"format"`
	SKUCount      int                     `json:"sku_count"`
	CanExport     bool                    `json:"can_export"`
	Validation    *model.ValidationResult `json:"validation"`
	Mappings      []model.ChannelMapping  `json:"mappings"`
}

func (s *Service) PreviewChannelExport(u *model.User, in ExportRequestInput) (*ExportPreviewResponse, error) {
	ws, dom := wsDom(u)
	revID := strings.TrimSpace(in.RevisionID)
	prodID := strings.TrimSpace(in.ProductID)
	if revID == "" && prodID != "" {
		_ = s.db.QueryRow(`SELECT current_revision_id FROM products WHERE id = ? AND workspace_id = ? AND domain_id = ?`, prodID, ws, dom).Scan(&revID)
	}
	if revID == "" {
		return nil, NewError(http.StatusUnprocessableEntity, "no_published_revision", "Product has no published revision to export")
	}
	var revProdID, revStatus, contentJSON string
	var revNo int
	err := s.db.QueryRow(
		`SELECT product_id, revision_no, status, content_json FROM product_revisions WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		revID, ws, dom,
	).Scan(&revProdID, &revNo, &revStatus, &contentJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "revision_not_found", "Revision not found")
	}
	if err != nil {
		return nil, err
	}
	if revStatus != "published" && revStatus != "superseded" {
		return nil, NewError(http.StatusUnprocessableEntity, "revision_not_published", "Only published revisions can be exported")
	}
	rv, err := s.getChannelRuleByIDOrCode(ws, dom, in.RuleVersionID, in.ChannelCode)
	if err != nil {
		return nil, err
	}
	vr, err := s.evaluateValidationInternal(ws, dom, revProdID, revID, rv, in.SKUFilter)
	if err != nil {
		return nil, err
	}
	var snap struct {
		SKUs []model.SKU `json:"skus"`
	}
	_ = json.Unmarshal([]byte(contentJSON), &snap)
	skuCnt := 0
	for _, sk := range snap.SKUs {
		if sk.Status == "active" && (len(in.SKUFilter) == 0 || slices.Contains(in.SKUFilter, sk.SKUCode)) {
			skuCnt++
		}
	}
	format := strings.TrimSpace(in.Format)
	if format == "" {
		format = "json"
	}
	return &ExportPreviewResponse{
		ProductID:     revProdID,
		RevisionID:    revID,
		RevisionNo:    revNo,
		ChannelCode:   rv.ChannelCode,
		RuleVersionID: rv.ID,
		RuleVersionNo: rv.VersionNo,
		Format:        format,
		SKUCount:      skuCnt,
		CanExport:     vr.Pass && skuCnt > 0,
		Validation:    vr,
		Mappings:      rv.Mappings,
	}, nil
}

func (s *Service) CreateChannelExport(u *model.User, in ExportRequestInput, dedupKey string, reqID string) (*model.ChannelExport, error) {
	if u.IsAI || (!u.HasRole("exporter") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Human exporter role required to create channel exports")
	}
	ws, dom := wsDom(u)
	prev, err := s.PreviewChannelExport(u, in)
	if err != nil {
		return nil, err
	}
	if !prev.CanExport {
		return nil, NewDetailsError(http.StatusUnprocessableEntity, "channel_validation_blocked",
			"Channel export blocked by validation or media license issues", prev.Validation)
	}
	format := prev.Format
	if format != "csv" && format != "json" && format != "zip" {
		return nil, NewError(http.StatusBadRequest, "invalid_format", "format must be csv, json, or zip")
	}

	now := nowUTC()
	expID := newID("exp")
	jobID := newID("job")
	if strings.TrimSpace(dedupKey) == "" {
		dedupKey = fmt.Sprintf("export:%s:%s:%s:%d", prev.RevisionID, prev.RuleVersionID, format, time.Now().UnixNano())
	} else {
		// Check if job with dedupKey already exists (CA-05 idempotency / restart safety)
		var existingExportID string
		if err := s.db.QueryRow(`SELECT id FROM channel_exports WHERE job_id IN (SELECT id FROM jobs WHERE dedup_key = ?)`, dedupKey).Scan(&existingExportID); err == nil && existingExportID != "" {
			return s.GetChannelExport(u, existingExportID)
		}
	}

	skuFilterBytes, _ := json.Marshal(in.SKUFilter)
	if len(skuFilterBytes) == 0 || string(skuFilterBytes) == "null" {
		skuFilterBytes = []byte("[]")
	}
	payloadBytes, _ := json.Marshal(map[string]any{"export_id": expID})

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO jobs(id, workspace_id, domain_id, kind, dedup_key, payload_json, status, attempts, max_attempts, lease_until, checkpoint_json, result_json, last_error, created_by, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		jobID, ws, dom, "channel_export", dedupKey, string(payloadBytes), "queued", 0, 3, "", `{"step":"queued"}`, `{}`, "", u.ID, now, now,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`INSERT INTO channel_exports(id, workspace_id, domain_id, product_id, revision_id, channel_code, rule_version_id, format, sku_filter_json, manifest_json, status, file_id, error_message, job_id, created_by, created_by_name, row_version, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		expID, ws, dom, prev.ProductID, prev.RevisionID, prev.ChannelCode, prev.RuleVersionID, format, string(skuFilterBytes), "{}", "queued", "", "", jobID, u.ID, u.Nickname, 1, now, now,
	)
	if err != nil {
		return nil, err
	}
	s.recordAudit(tx, ws, dom, "channel_export", expID, "create", u, nil, map[string]any{"channel": prev.ChannelCode, "revision_id": prev.RevisionID, "format": format}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	// Execute synchronously (resumable via persistent job table) so UI/API gets ready package immediately while remaining resumable on crash
	if err := s.ExecuteExportJob(jobID); err != nil {
		return nil, err
	}
	return s.GetChannelExport(u, expID)
}

// ExecuteExportJob runs or resumes a persistent channel_export job without duplicating packages (CA-05).
func (s *Service) ExecuteExportJob(jobID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	var ws, dom, payloadJSON, jobStatus, checkpointJSON string
	var attempts int
	err := s.db.QueryRow(
		`SELECT workspace_id, domain_id, payload_json, status, checkpoint_json, attempts FROM jobs WHERE id = ?`,
		jobID,
	).Scan(&ws, &dom, &payloadJSON, &jobStatus, &checkpointJSON, &attempts)
	if err != nil {
		return err
	}
	if jobStatus == "completed" {
		return nil // Already completed — never duplicate!
	}

	var payload struct {
		ExportID string `json:"export_id"`
	}
	_ = json.Unmarshal([]byte(payloadJSON), &payload)
	if payload.ExportID == "" {
		return errors.New("job payload missing export_id")
	}

	var prodID, revID, chCode, ruleVerID, format, skuFilterJSON, curFileID, expStatus string
	var createdBy int64
	var createdByName string
	err = s.db.QueryRow(
		`SELECT product_id, revision_id, channel_code, rule_version_id, format, sku_filter_json, file_id, status, created_by, created_by_name
		 FROM channel_exports WHERE id = ?`,
		payload.ExportID,
	).Scan(&prodID, &revID, &chCode, &ruleVerID, &format, &skuFilterJSON, &curFileID, &expStatus, &createdBy, &createdByName)
	if err != nil {
		return err
	}
	// If interrupted after file was already written, finalize without rebuilding!
	if curFileID != "" && expStatus == "ready" {
		_, _ = s.db.Exec(`UPDATE jobs SET status='completed', checkpoint_json='{"step":"done"}', updated_at=? WHERE id=?`, nowUTC(), jobID)
		return nil
	}

	now := nowUTC()
	leaseUntil := time.Now().UTC().Add(2 * time.Minute).Format(time.RFC3339)
	_, _ = s.db.Exec(`UPDATE jobs SET status='running', attempts=attempts+1, lease_until=?, checkpoint_json='{"step":"validating"}', updated_at=? WHERE id=?`, leaseUntil, now, jobID)
	_, _ = s.db.Exec(`UPDATE channel_exports SET status='validating', updated_at=? WHERE id=?`, now, payload.ExportID)

	var skuFilter []string
	_ = json.Unmarshal([]byte(skuFilterJSON), &skuFilter)
	rv, err := s.getChannelRuleByIDOrCode(ws, dom, ruleVerID, chCode)
	if err != nil {
		return s.failExportJob(jobID, payload.ExportID, err.Error())
	}

	// Read frozen revision content and media manifest (CA-03: later draft edits never touch this!)
	var revNo int
	var contentJSON, manifestJSON string
	err = s.db.QueryRow(`SELECT revision_no, content_json, media_manifest_json FROM product_revisions WHERE id = ?`, revID).Scan(&revNo, &contentJSON, &manifestJSON)
	if err != nil {
		return s.failExportJob(jobID, payload.ExportID, err.Error())
	}

	_, _ = s.db.Exec(`UPDATE jobs SET checkpoint_json='{"step":"building"}', updated_at=? WHERE id=?`, nowUTC(), jobID)
	_, _ = s.db.Exec(`UPDATE channel_exports SET status='building', updated_at=? WHERE id=?`, nowUTC(), payload.ExportID)

	var snap struct {
		Product model.Product          `json:"product"`
		SKUs    []model.SKU            `json:"skus"`
		Values  []model.AttributeValue `json:"values"`
		Locales []model.ProductLocale  `json:"locales"`
	}
	_ = json.Unmarshal([]byte(contentJSON), &snap)
	var mediaManifest []model.MediaManifestItem
	_ = json.Unmarshal([]byte(manifestJSON), &mediaManifest)

	// Filter SKUs
	exportSKUs := make([]model.SKU, 0, len(snap.SKUs))
	for _, sk := range snap.SKUs {
		if sk.Status != "active" {
			continue
		}
		if len(skuFilter) > 0 && !slices.Contains(skuFilter, sk.SKUCode) {
			continue
		}
		exportSKUs = append(exportSKUs, sk)
	}

	// Build mapped rows respecting channel_mappings & forbidden fields
	rowsOut := s.buildExportRows(snap.Product, exportSKUs, snap.Locales, mediaManifest, rv)

	// Stream package to file
	fileID := curFileID
	var storageKey, origName, mimeType string
	var outBuf bytes.Buffer
	switch format {
	case "csv":
		origName = fmt.Sprintf("%s_%s_v%d.csv", snap.Product.Code, chCode, revNo)
		mimeType = "text/csv; charset=utf-8"
		// UTF-8 BOM + formula-injection safe + leading-zero preserved strings
		outBuf.Write([]byte{0xEF, 0xBB, 0xBF})
		cw := csv.NewWriter(&outBuf)
		headers := []string{"product_code", "style_code", "sku_code", "barcode", "variant_key", "title_zh", "title_en", "material_zh", "material_en", "ref_price", "primary_image_sha256"}
		_ = cw.Write(headers)
		for _, r := range rowsOut {
			rec := make([]string, len(headers))
			for i, h := range headers {
				rec[i] = SanitizeCSVCell(fmt.Sprintf("%v", r[h]))
			}
			_ = cw.Write(rec)
		}
		cw.Flush()
	case "json":
		origName = fmt.Sprintf("%s_%s_v%d.json", snap.Product.Code, chCode, revNo)
		mimeType = "application/json; charset=utf-8"
		pkg := map[string]any{
			"export_id":       payload.ExportID,
			"channel_code":    chCode,
			"rule_version_id": rv.ID,
			"rule_version_no": rv.VersionNo,
			"product_code":    snap.Product.Code,
			"style_code":      snap.Product.StyleCode,
			"revision_id":     revID,
			"revision_no":     revNo,
			"exported_at":     nowUTC(),
			"mappings":        rv.Mappings,
			"items":           rowsOut,
			"media_manifest":  mediaManifest,
		}
		enc := json.NewEncoder(&outBuf)
		enc.SetIndent("", "  ")
		_ = enc.Encode(pkg)
	case "zip":
		origName = fmt.Sprintf("%s_%s_v%d.zip", snap.Product.Code, chCode, revNo)
		mimeType = "application/zip"
		zw := zip.NewWriter(&outBuf)
		// 1. manifest.json
		jw, _ := zw.Create("manifest.json")
		pkg := map[string]any{
			"export_id":       payload.ExportID,
			"channel_code":    chCode,
			"rule_version_no": rv.VersionNo,
			"product_code":    snap.Product.Code,
			"style_code":      snap.Product.StyleCode,
			"revision_no":     revNo,
			"items":           rowsOut,
			"media_manifest":  mediaManifest,
		}
		jb, _ := json.MarshalIndent(pkg, "", "  ")
		_, _ = jw.Write(jb)
		// 2. catalog.csv
		cwFile, _ := zw.Create("catalog.csv")
		_, _ = cwFile.Write([]byte{0xEF, 0xBB, 0xBF})
		cw := csv.NewWriter(cwFile)
		headers := []string{"product_code", "style_code", "sku_code", "barcode", "variant_key", "title_zh", "title_en", "material_zh", "material_en", "ref_price", "primary_image_sha256"}
		_ = cw.Write(headers)
		for _, r := range rowsOut {
			rec := make([]string, len(headers))
			for i, h := range headers {
				rec[i] = SanitizeCSVCell(fmt.Sprintf("%v", r[h]))
			}
			_ = cw.Write(rec)
		}
		cw.Flush()
		// 3. media files
		for _, m := range mediaManifest {
			if m.FileID == "" {
				continue
			}
			var skey, oname string
			if err := s.db.QueryRow(`SELECT storage_key, orig_name FROM files WHERE id = ?`, m.FileID).Scan(&skey, &oname); err == nil {
				fpath := filepath.Join(s.cfg.DataDir, "files", skey)
				if f, err := os.Open(fpath); err == nil {
					entryName := fmt.Sprintf("media/%02d_%s_%s", m.Position, m.SKUCode, filepath.Base(oname))
					if fw, err := zw.Create(entryName); err == nil {
						_, _ = io.Copy(fw, f)
					}
					f.Close()
				}
			}
		}
		_ = zw.Close()
	}

	rawBytes := outBuf.Bytes()
	digest := sha256Hex(rawBytes)
	if fileID == "" {
		rKey, _ := randomHexToken(12)
		storageKey = rKey + filepath.Ext(origName)
		dest := filepath.Join(s.cfg.DataDir, "exports", storageKey)
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return s.failExportJob(jobID, payload.ExportID, err.Error())
		}
		if err := os.WriteFile(dest, rawBytes, 0o600); err != nil {
			return s.failExportJob(jobID, payload.ExportID, err.Error())
		}
		fileID = newID("fil")
		_, err = s.db.Exec(
			`INSERT INTO files(id, workspace_id, domain_id, storage_key, orig_name, mime_type, size_bytes, sha256, width, height, uploaded_by, uploaded_by_name, created_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			fileID, ws, dom, storageKey, origName, mimeType, int64(len(rawBytes)), digest, 0, 0, createdBy, createdByName, nowUTC(),
		)
		if err != nil {
			return s.failExportJob(jobID, payload.ExportID, err.Error())
		}
	}

	manifestObj := map[string]any{
		"file_id":         fileID,
		"file_sha256":     digest,
		"size_bytes":      len(rawBytes),
		"sku_count":       len(exportSKUs),
		"revision_no":     revNo,
		"rule_version_no": rv.VersionNo,
		"media_digests":   collectMediaDigests(mediaManifest),
		"generated_at":    nowUTC(),
	}
	mBytes, _ := json.Marshal(manifestObj)
	doneAt := nowUTC()
	_, _ = s.db.Exec(
		`UPDATE channel_exports SET status='ready', file_id=?, manifest_json=?, error_message='', row_version=row_version+1, updated_at=? WHERE id=?`,
		fileID, string(mBytes), doneAt, payload.ExportID,
	)
	_, _ = s.db.Exec(
		`UPDATE jobs SET status='completed', checkpoint_json='{"step":"done"}', result_json=?, updated_at=? WHERE id=?`,
		string(mBytes), doneAt, jobID,
	)
	return nil
}

func (s *Service) failExportJob(jobID, exportID, msg string) error {
	now := nowUTC()
	_, _ = s.db.Exec(`UPDATE channel_exports SET status='failed', error_message=?, updated_at=? WHERE id=?`, msg, now, exportID)
	_, _ = s.db.Exec(`UPDATE jobs SET status='failed', last_error=?, updated_at=? WHERE id=?`, msg, now, jobID)
	return NewError(http.StatusInternalServerError, "export_failed", msg)
}

func collectMediaDigests(items []model.MediaManifestItem) map[string]string {
	m := make(map[string]string, len(items))
	for _, it := range items {
		k := it.SKUCode
		if k == "" {
			k = "SPU"
		}
		m[k+":"+it.Usage+":"+it.MediaID] = it.SHA256
	}
	return m
}

func (s *Service) buildExportRows(prod model.Product, skus []model.SKU, locales []model.ProductLocale, media []model.MediaManifestItem, rv *model.ChannelRuleVersion) []map[string]any {
	zhTitle, enTitle := prod.Title, ""
	for _, pl := range locales {
		if pl.Locale == "zh-CN" && pl.Title != "" {
			zhTitle = pl.Title
		}
		if pl.Locale == "en-US" && pl.Title != "" {
			enTitle = pl.Title
		}
	}
	mediaBySKU := map[string]model.MediaManifestItem{}
	for _, m := range media {
		if m.Usage == "primary" && m.SKUID != "" {
			if _, exists := mediaBySKU[m.SKUID]; !exists {
				mediaBySKU[m.SKUID] = m
			}
		}
	}
	rows := make([]map[string]any, 0, len(skus))
	for _, sk := range skus {
		findVal := func(code, loc string) string {
			for _, v := range sk.Values {
				if v.AttrCode == code && (loc == "" || v.Locale == loc) && valueNonEmpty(v.Value) {
					return fmt.Sprintf("%v", v.Value)
				}
			}
			return ""
		}
		skuTitleEN := findVal("title_en", "en-US")
		if skuTitleEN == "" {
			skuTitleEN = enTitle
		}
		matZH := findVal("material", "zh-CN")
		matEN := findVal("material", "en-US")
		primSHA := ""
		if pm, ok := mediaBySKU[sk.ID]; ok {
			primSHA = pm.SHA256
		}
		row := map[string]any{
			"product_code":         prod.Code,
			"style_code":           prod.StyleCode,
			"sku_code":             sk.SKUCode,
			"barcode":              sk.Barcode,
			"variant_key":          sk.VariantKey,
			"title_zh":             zhTitle,
			"title_en":             skuTitleEN,
			"material_zh":          matZH,
			"material_en":          matEN,
			"ref_price":            fmt.Sprintf("%.2f", float64(sk.RefPriceCents)/100.0),
			"currency":             sk.Currency,
			"primary_image_sha256": primSHA,
		}
		// Apply channel mappings (finite safe transforms)
		for _, mp := range rv.Mappings {
			if raw, ok := row[mp.SourceField]; ok {
				row[mp.TargetField] = applyTransform(fmt.Sprintf("%v", raw), mp.TransformRule)
			}
		}
		// Remove forbidden fields
		for _, ff := range rv.Schema.ForbiddenFields {
			delete(row, ff)
		}
		rows = append(rows, row)
	}
	return rows
}

// ResumePendingJobs picks up queued/stale-leased export jobs on restart without duplicating output (CA-05).
func (s *Service) ResumePendingJobs() int {
	now := nowUTC()
	rows, err := s.db.Query(
		`SELECT id FROM jobs WHERE kind = 'channel_export' AND (status = 'queued' OR (status = 'running' AND lease_until < ?)) AND attempts < max_attempts`,
		now,
	)
	if err != nil {
		return 0
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	resumed := 0
	for _, id := range ids {
		if err := s.ExecuteExportJob(id); err == nil {
			resumed++
		}
	}
	return resumed
}

func (s *Service) GetChannelExport(u *model.User, exportID string) (*model.ChannelExport, error) {
	ws, dom := wsDom(u)
	var e model.ChannelExport
	var sfj, mj string
	err := s.db.QueryRow(
		`SELECT ce.id, ce.product_id, COALESCE(p.code,''), COALESCE(p.title,''), ce.revision_id, COALESCE(pr.revision_no,0),
		        ce.channel_code, COALESCE(cr.channel_name,''), ce.rule_version_id, COALESCE(cr.version_no,0),
		        ce.format, ce.sku_filter_json, ce.manifest_json, ce.status, ce.file_id, ce.error_message, ce.job_id,
		        ce.created_by, ce.created_by_name, ce.row_version, ce.created_at, ce.updated_at
		 FROM channel_exports ce
		 LEFT JOIN products p ON p.id = ce.product_id
		 LEFT JOIN product_revisions pr ON pr.id = ce.revision_id
		 LEFT JOIN channel_rule_versions cr ON cr.id = ce.rule_version_id
		 WHERE ce.id = ? AND ce.workspace_id = ? AND ce.domain_id = ?`,
		exportID, ws, dom,
	).Scan(
		&e.ID, &e.ProductID, &e.ProductCode, &e.ProductTitle, &e.RevisionID, &e.RevisionNo,
		&e.ChannelCode, &e.ChannelName, &e.RuleVersionID, &e.RuleVersionNo,
		&e.Format, &sfj, &mj, &e.Status, &e.FileID, &e.ErrorMessage, &e.JobID,
		&e.CreatedBy, &e.CreatedByName, &e.RowVersion, &e.CreatedAt, &e.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Channel export not found")
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(sfj), &e.SKUFilter)
	_ = json.Unmarshal([]byte(mj), &e.Manifest)
	if e.SKUFilter == nil {
		e.SKUFilter = []string{}
	}
	if e.FileID != "" {
		e.DownloadURL = "/apps/catalog/api/files/" + e.FileID + "/download"
	}
	e.Receipts = s.loadReceiptsInternal(e.ID)
	// CA-05: Ready package NEVER claims platform accepted/listed until a receipt is recorded!
	if len(e.Receipts) == 0 {
		if e.Status == "ready" {
			e.PlatformStatus = "pending_receipt"
		} else {
			e.PlatformStatus = "not_submitted"
		}
	} else {
		e.PlatformStatus = e.Receipts[0].Status
	}
	// Check if any media in the product now has expired/revoked license -> flag historical export risk
	var badLic int
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM product_media WHERE product_id = ? AND license_status != 'valid'`, e.ProductID).Scan(&badLic)
	if badLic > 0 {
		e.RiskFlag = "media_license_risk"
	}
	return &e, nil
}

func (s *Service) ListChannelExports(u *model.User, productID string) ([]model.ChannelExport, error) {
	ws, dom := wsDom(u)
	q := `SELECT id FROM channel_exports WHERE workspace_id = ? AND domain_id = ?`
	args := []any{ws, dom}
	if strings.TrimSpace(productID) != "" && productID != "all" {
		q += ` AND product_id = ?`
		args = append(args, productID)
	}
	q += ` ORDER BY created_at DESC LIMIT 100`
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	out := make([]model.ChannelExport, 0, len(ids))
	for _, id := range ids {
		if e, err := s.GetChannelExport(u, id); err == nil {
			out = append(out, *e)
		}
	}
	return out, nil
}

func (s *Service) loadReceiptsInternal(exportID string) []model.ChannelReceipt {
	rows, err := s.db.Query(
		`SELECT id, export_id, external_batch, status, accepted_skus_json, rejected_skus_json, reason, recorded_by, recorded_by_name, created_at
		 FROM channel_receipts WHERE export_id = ? ORDER BY created_at DESC`,
		exportID,
	)
	if err != nil {
		return []model.ChannelReceipt{}
	}
	defer rows.Close()
	out := []model.ChannelReceipt{}
	for rows.Next() {
		var rc model.ChannelReceipt
		var aj, rj string
		if err := rows.Scan(&rc.ID, &rc.ExportID, &rc.ExternalBatch, &rc.Status, &aj, &rj, &rc.Reason, &rc.RecordedBy, &rc.RecordedByName, &rc.CreatedAt); err == nil {
			_ = json.Unmarshal([]byte(aj), &rc.AcceptedSKUs)
			_ = json.Unmarshal([]byte(rj), &rc.RejectedSKUs)
			if rc.AcceptedSKUs == nil {
				rc.AcceptedSKUs = []string{}
			}
			if rc.RejectedSKUs == nil {
				rc.RejectedSKUs = []string{}
			}
			out = append(out, rc)
		}
	}
	return out
}

type RecordReceiptInput struct {
	ExternalBatch string   `json:"external_batch"`
	Status        string   `json:"status"` // recorded | accepted | partial | rejected
	AcceptedSKUs  []string `json:"accepted_skus"`
	RejectedSKUs  []string `json:"rejected_skus"`
	Reason        string   `json:"reason"`
}

func (s *Service) RecordChannelReceipt(u *model.User, exportID string, in RecordReceiptInput, reqID string) (*model.ChannelReceipt, error) {
	if u.IsAI || (!u.HasRole("exporter") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Human exporter role required to record platform receipts")
	}
	ws, dom := wsDom(u)
	var expStatus string
	if err := s.db.QueryRow(`SELECT status FROM channel_exports WHERE id = ? AND workspace_id = ? AND domain_id = ?`, exportID, ws, dom).Scan(&expStatus); err != nil {
		return nil, NewError(http.StatusNotFound, "not_found", "Channel export not found")
	}
	if expStatus != "ready" {
		return nil, NewError(http.StatusConflict, "export_not_ready", "Receipts can only be recorded for ready exports")
	}
	st := strings.TrimSpace(in.Status)
	if !slices.Contains([]string{"recorded", "accepted", "partial", "rejected"}, st) {
		return nil, NewError(http.StatusBadRequest, "invalid_status", "status must be recorded, accepted, partial, or rejected")
	}
	if strings.TrimSpace(in.ExternalBatch) == "" {
		return nil, NewError(http.StatusBadRequest, "invalid_request", "external_batch is required")
	}
	if in.AcceptedSKUs == nil {
		in.AcceptedSKUs = []string{}
	}
	if in.RejectedSKUs == nil {
		in.RejectedSKUs = []string{}
	}
	aj, _ := json.Marshal(in.AcceptedSKUs)
	rj, _ := json.Marshal(in.RejectedSKUs)
	now := nowUTC()
	rc := &model.ChannelReceipt{
		ID:             newID("rcp"),
		ExportID:       exportID,
		ExternalBatch:  strings.TrimSpace(in.ExternalBatch),
		Status:         st,
		AcceptedSKUs:   in.AcceptedSKUs,
		RejectedSKUs:   in.RejectedSKUs,
		Reason:         strings.TrimSpace(in.Reason),
		RecordedBy:     u.ID,
		RecordedByName: u.Nickname,
		CreatedAt:      now,
	}
	_, err := s.db.Exec(
		`INSERT INTO channel_receipts(id, workspace_id, domain_id, export_id, external_batch, status, accepted_skus_json, rejected_skus_json, reason, recorded_by, recorded_by_name, created_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
		rc.ID, ws, dom, exportID, rc.ExternalBatch, rc.Status, string(aj), string(rj), rc.Reason, u.ID, u.Nickname, now,
	)
	if err != nil {
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, "channel_receipt", rc.ID, "record_receipt", u, nil, rc, rc.Reason, "ui", reqID)
	return rc, nil
}

// ---------- Public Product Shares (Published Projection Only, Instant Revocation, Share-Scoped Media) ----------

type CreateShareInput struct {
	Title      string         `json:"title"`
	Projection map[string]any `json:"projection"`
	ExpiresAt  string         `json:"expires_at"`
	Passcode   string         `json:"passcode"`
}

func (s *Service) ListProductShares(u *model.User, productID string) ([]model.ProductShare, error) {
	ws, dom := wsDom(u)
	q := `SELECT ps.id, ps.product_id, COALESCE(p.code,''), COALESCE(p.title,''), ps.revision_id, COALESCE(pr.revision_no,0),
	             ps.title, ps.projection_json, ps.token_preview, ps.raw_token, ps.passcode_digest, ps.expires_at, ps.revoked_at, ps.view_count,
	             ps.created_by, ps.created_by_name, ps.created_at
	      FROM product_shares ps
	      LEFT JOIN products p ON p.id = ps.product_id
	      LEFT JOIN product_revisions pr ON pr.id = ps.revision_id
	      WHERE ps.workspace_id = ? AND ps.domain_id = ?`
	args := []any{ws, dom}
	if strings.TrimSpace(productID) != "" && productID != "all" {
		q += ` AND ps.product_id = ?`
		args = append(args, productID)
	}
	q += ` ORDER BY ps.created_at DESC`
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	now := time.Now().UTC()
	out := []model.ProductShare{}
	for rows.Next() {
		var sh model.ProductShare
		var pj, pd string
		if err := rows.Scan(&sh.ID, &sh.ProductID, &sh.ProductCode, &sh.ProductTitle, &sh.RevisionID, &sh.RevisionNo,
			&sh.Title, &pj, &sh.TokenPreview, &sh.RawToken, &pd, &sh.ExpiresAt, &sh.RevokedAt, &sh.ViewCount,
			&sh.CreatedBy, &sh.CreatedByName, &sh.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(pj), &sh.Projection)
		sh.HasPasscode = pd != ""
		active := sh.RevokedAt == ""
		if active && sh.ExpiresAt != "" {
			if t, err := time.Parse(time.RFC3339, sh.ExpiresAt); err == nil && !t.After(now) {
				active = false
			}
		}
		sh.Active = active
		if u.IsAI {
			sh.RawToken = "" // NEVER expose share tokens to AI
		}
		out = append(out, sh)
	}
	return out, nil
}

func (s *Service) CreateProductShare(u *model.User, revID string, in CreateShareInput, reqID string) (*model.ProductShare, error) {
	if u.IsAI || (!u.HasRole("exporter") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Human exporter/admin role required to create public shares")
	}
	ws, dom := wsDom(u)
	var prodID, status, mediaJSON string
	var revNo int
	err := s.db.QueryRow(
		`SELECT product_id, revision_no, status, media_manifest_json FROM product_revisions WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		revID, ws, dom,
	).Scan(&prodID, &revNo, &status, &mediaJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Revision not found")
	}
	if err != nil {
		return nil, err
	}
	if status != "published" {
		return nil, NewError(http.StatusUnprocessableEntity, "not_published", "Only published revisions can be shared publicly")
	}

	// CA-04: Block public share if any attached media has expired or revoked license!
	var manifest []model.MediaManifestItem
	_ = json.Unmarshal([]byte(mediaJSON), &manifest)
	liveMedia, _ := s.loadProductMediaInternal(ws, dom, prodID)
	liveByID := map[string]model.ProductMedia{}
	for _, lm := range liveMedia {
		liveByID[lm.ID] = lm
	}
	nowTime := time.Now().UTC()
	for _, mi := range manifest {
		ls, le := mi.LicenseStatus, mi.LicenseExpiresAt
		if lm, ok := liveByID[mi.MediaID]; ok {
			ls, le = lm.LicenseStatus, lm.LicenseExpiresAt
		}
		if !isLicenseActive(ls, le, nowTime) {
			return nil, NewDetailsError(http.StatusUnprocessableEntity, "media_license_invalid",
				"Public share blocked: attached media license is expired or revoked",
				map[string]any{"media_id": mi.MediaID, "external_asset_ref": mi.ExternalAssetRef, "license_status": ls})
		}
	}

	proj := in.Projection
	if proj == nil {
		proj = map[string]any{
			"include_ref_price":  true,
			"include_style_code": false,
			"include_barcode":    false,
			"include_media":      true,
			"locales":            []string{"zh-CN", "en-US"},
		}
	}
	// Strictly forbid internal cost or procurement notes in projection
	delete(proj, "internal_cost_cents")
	delete(proj, "procurement_note")

	rawToken, err := randomHexToken(24)
	if err != nil {
		return nil, err
	}
	digest := sha256String(rawToken)
	preview := rawToken[:6] + "..." + rawToken[len(rawToken)-4:]
	passDigest := ""
	if strings.TrimSpace(in.Passcode) != "" {
		passDigest = sha256String(strings.TrimSpace(in.Passcode))
	}
	expiresAt := strings.TrimSpace(in.ExpiresAt)
	if expiresAt == "" {
		expiresAt = time.Now().UTC().Add(30 * 24 * time.Hour).Format(time.RFC3339)
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = fmt.Sprintf("公开商品资料 v%d", revNo)
	}
	pj, _ := json.Marshal(proj)
	now := nowUTC()
	shID := newID("shr")
	_, err = s.db.Exec(
		`INSERT INTO product_shares(id, workspace_id, domain_id, product_id, revision_id, title, projection_json, token_digest, token_preview, raw_token, passcode_digest, expires_at, revoked_at, view_count, created_by, created_by_name, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		shID, ws, dom, prodID, revID, title, string(pj), digest, preview, rawToken, passDigest, expiresAt, "", 0, u.ID, u.Nickname, now, now,
	)
	if err != nil {
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, "product_share", shID, "create_share", u, nil, map[string]any{"revision_id": revID, "expires_at": expiresAt, "token_preview": preview}, "", "ui", reqID)
	return &model.ProductShare{
		ID:            shID,
		ProductID:     prodID,
		RevisionID:    revID,
		RevisionNo:    revNo,
		Title:         title,
		Projection:    proj,
		TokenPreview:  preview,
		RawToken:      rawToken,
		HasPasscode:   passDigest != "",
		ExpiresAt:     expiresAt,
		Active:        true,
		CreatedBy:     u.ID,
		CreatedByName: u.Nickname,
		CreatedAt:     now,
	}, nil
}

func (s *Service) RevokeProductShare(u *model.User, shareID string, reqID string) error {
	if u.IsAI || (!u.HasRole("exporter") && !u.HasRole("admin")) {
		return NewError(http.StatusForbidden, "forbidden", "Human exporter/admin role required to revoke shares")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	res, err := s.db.Exec(
		`UPDATE product_shares SET revoked_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		now, now, shareID, ws, dom,
	)
	if err != nil {
		return err
	}
	if aff, _ := res.RowsAffected(); aff == 0 {
		return NewError(http.StatusNotFound, "not_found", "Share not found")
	}
	s.recordAudit(s.db, ws, dom, "product_share", shareID, "revoke_share", u, nil, map[string]any{"revoked_at": now}, "", "ui", reqID)
	return nil
}

func (s *Service) validateActiveShareByToken(token string) (shareID, ws, dom, prodID, revID, title, projJSON string, err error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return "", "", "", "", "", "", "", NewError(http.StatusNotFound, "not_found", "Shared product not found or link expired")
	}
	digest := sha256String(token)
	var expiresAt, revokedAt string
	qErr := s.db.QueryRow(
		`SELECT id, workspace_id, domain_id, product_id, revision_id, title, projection_json, expires_at, revoked_at
		 FROM product_shares WHERE token_digest = ?`,
		digest,
	).Scan(&shareID, &ws, &dom, &prodID, &revID, &title, &projJSON, &expiresAt, &revokedAt)
	if errors.Is(qErr, sql.ErrNoRows) {
		return "", "", "", "", "", "", "", NewError(http.StatusNotFound, "not_found", "Shared product not found or link expired")
	}
	if qErr != nil {
		return "", "", "", "", "", "", "", qErr
	}
	if revokedAt != "" {
		return "", "", "", "", "", "", "", NewError(http.StatusNotFound, "not_found", "Shared product not found or link expired")
	}
	if expiresAt != "" {
		if t, err := time.Parse(time.RFC3339, expiresAt); err == nil && !t.After(time.Now().UTC()) {
			return "", "", "", "", "", "", "", NewError(http.StatusNotFound, "not_found", "Shared product not found or link expired")
		}
	}
	return shareID, ws, dom, prodID, revID, title, projJSON, nil
}

// GetSharedProduct returns strictly the published revision's projected fields (CA-06: zero internal cost, notes, or drafts).
func (s *Service) GetSharedProduct(token, reqLocale string) (*model.PublicProductView, error) {
	shareID, ws, dom, prodID, revID, shareTitle, projJSON, err := s.validateActiveShareByToken(token)
	if err != nil {
		return nil, err
	}
	var revNo int
	var revStatus, contentJSON, mediaJSON, publishedAt string
	err = s.db.QueryRow(
		`SELECT revision_no, status, content_json, media_manifest_json, published_at FROM product_revisions WHERE id = ?`,
		revID,
	).Scan(&revNo, &revStatus, &contentJSON, &mediaJSON, &publishedAt)
	if err != nil || (revStatus != "published" && revStatus != "superseded") {
		return nil, NewError(http.StatusNotFound, "not_found", "Shared product not found or link expired")
	}

	var proj map[string]any
	_ = json.Unmarshal([]byte(projJSON), &proj)
	includeRefPrice, _ := proj["include_ref_price"].(bool)
	includeStyleCode, _ := proj["include_style_code"].(bool)
	includeBarcode, _ := proj["include_barcode"].(bool)
	includeMedia := true
	if v, ok := proj["include_media"].(bool); ok {
		includeMedia = v
	}

	var snap struct {
		Product model.Product          `json:"product"`
		SKUs    []model.SKU            `json:"skus"`
		Values  []model.AttributeValue `json:"values"`
		Locales []model.ProductLocale  `json:"locales"`
	}
	_ = json.Unmarshal([]byte(contentJSON), &snap)
	var manifest []model.MediaManifestItem
	_ = json.Unmarshal([]byte(mediaJSON), &manifest)

	// Pick requested locale or zh-CN default
	loc := strings.TrimSpace(reqLocale)
	if loc == "en" {
		loc = "en-US"
	} else if loc == "zh" || loc == "" {
		loc = "zh-CN"
	}
	var chosenLocale *model.ProductLocale
	availLocales := []string{}
	for i := range snap.Locales {
		availLocales = append(availLocales, snap.Locales[i].Locale)
		if snap.Locales[i].Locale == loc {
			cp := snap.Locales[i]
			chosenLocale = &cp
		}
	}
	if chosenLocale == nil && len(snap.Locales) > 0 {
		cp := snap.Locales[0]
		chosenLocale = &cp
	}

	title := snap.Product.Title
	subtitle, descHTML := "", ""
	if chosenLocale != nil {
		if chosenLocale.Title != "" {
			title = chosenLocale.Title
		}
		subtitle = chosenLocale.Subtitle
		descHTML = chosenLocale.DescriptionHTML
	}

	// Build projected SKUs (never include internal fields)
	skusOut := make([]map[string]any, 0, len(snap.SKUs))
	for _, sk := range snap.SKUs {
		if sk.Status != "active" {
			continue
		}
		item := map[string]any{
			"sku_code":      sk.SKUCode,
			"variant_attrs": sk.VariantAttrs,
		}
		if includeBarcode && sk.Barcode != "" {
			item["barcode"] = sk.Barcode
		}
		if includeRefPrice && sk.RefPriceCents > 0 {
			item["ref_price"] = fmt.Sprintf("%.2f", float64(sk.RefPriceCents)/100.0)
			item["currency"] = sk.Currency
		}
		// Include non-internal localized attributes
		attrs := map[string]any{}
		for _, v := range sk.Values {
			if v.Locale == loc || v.Locale == "zh-CN" {
				if _, exists := attrs[v.AttrCode]; !exists || v.Locale == loc {
					attrs[v.AttrCode] = v.Value
				}
			}
		}
		item["attributes"] = attrs
		skusOut = append(skusOut, item)
	}

	// Share-scoped media URLs (never expose internal permanent file download URLs!)
	mediaOut := []model.PublicMediaItem{}
	if includeMedia {
		liveMedia, _ := s.loadProductMediaInternal(ws, dom, prodID)
		liveByID := map[string]model.ProductMedia{}
		for _, lm := range liveMedia {
			liveByID[lm.ID] = lm
		}
		nowTime := time.Now().UTC()
		for _, mi := range manifest {
			if mi.FileID == "" {
				continue
			}
			ls, le := mi.LicenseStatus, mi.LicenseExpiresAt
			if lm, ok := liveByID[mi.MediaID]; ok {
				ls, le = lm.LicenseStatus, lm.LicenseExpiresAt
			}
			if !isLicenseActive(ls, le, nowTime) {
				continue // Do not serve expired/revoked media
			}
			mediaOut = append(mediaOut, model.PublicMediaItem{
				ID:       mi.MediaID,
				SKUCode:  mi.SKUCode,
				Usage:    mi.Usage,
				Locale:   mi.Locale,
				Position: mi.Position,
				AltText:  mi.AltText,
				Width:    mi.Width,
				Height:   mi.Height,
				URL:      fmt.Sprintf("/apps/catalog/public/products/%s/media/%s", token, mi.MediaID),
			})
		}
	}

	// Increment view count
	_, _ = s.db.Exec(`UPDATE product_shares SET view_count = view_count + 1 WHERE id = ?`, shareID)

	view := &model.PublicProductView{
		ShareTitle:       shareTitle,
		ProductCode:      snap.Product.Code,
		Brand:            snap.Product.Brand,
		RevisionNo:       revNo,
		PublishedAt:      publishedAt,
		Locale:           loc,
		Title:            title,
		Subtitle:         subtitle,
		Description:      descHTML,
		Attributes:       []map[string]any{},
		SKUs:             skusOut,
		Media:            mediaOut,
		AvailableLocales: availLocales,
		Notice:           "仅展示已发布商品投影信息；参考价仅作资料展示，不构成报价或成交依据。",
	}
	if includeStyleCode {
		view.StyleCode = snap.Product.StyleCode
	}
	return view, nil
}

// GetSharedProductMedia serves share-scoped media and immediately rejects revoked/expired shares or revoked media (CA-06).
func (s *Service) GetSharedProductMedia(token, mediaID string) (string, *model.FileMeta, error) {
	_, ws, dom, prodID, revID, _, projJSON, err := s.validateActiveShareByToken(token)
	if err != nil {
		return "", nil, err
	}
	var proj map[string]any
	_ = json.Unmarshal([]byte(projJSON), &proj)
	if v, ok := proj["include_media"].(bool); ok && !v {
		return "", nil, NewError(http.StatusNotFound, "not_found", "Media not available")
	}

	var mediaJSON string
	if err := s.db.QueryRow(`SELECT media_manifest_json FROM product_revisions WHERE id = ?`, revID).Scan(&mediaJSON); err != nil {
		return "", nil, NewError(http.StatusNotFound, "not_found", "Media not available")
	}
	var manifest []model.MediaManifestItem
	_ = json.Unmarshal([]byte(mediaJSON), &manifest)
	var target *model.MediaManifestItem
	for i := range manifest {
		if manifest[i].MediaID == mediaID {
			target = &manifest[i]
			break
		}
	}
	if target == nil || target.FileID == "" {
		return "", nil, NewError(http.StatusNotFound, "not_found", "Media not found in shared projection")
	}
	// Verify live license is still active
	var ls, le string
	if err := s.db.QueryRow(`SELECT license_status, license_expires_at FROM product_media WHERE id = ? AND product_id = ?`, mediaID, prodID).Scan(&ls, &le); err == nil {
		if !isLicenseActive(ls, le, time.Now().UTC()) {
			return "", nil, NewError(http.StatusNotFound, "not_found", "Media license expired or revoked")
		}
	}
	var storageKey string
	fm := &model.FileMeta{}
	if err := s.db.QueryRow(
		`SELECT id, storage_key, orig_name, mime_type, size_bytes, sha256, width, height FROM files WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		target.FileID, ws, dom,
	).Scan(&fm.ID, &storageKey, &fm.OrigName, &fm.MimeType, &fm.SizeBytes, &fm.SHA256, &fm.Width, &fm.Height); err != nil {
		return "", nil, NewError(http.StatusNotFound, "not_found", "Media file not found")
	}
	fpath := filepath.Join(s.cfg.DataDir, "files", storageKey)
	if _, err := os.Stat(fpath); err != nil {
		return "", nil, NewError(http.StatusNotFound, "not_found", "Media file missing")
	}
	return fpath, fm, nil
}

// ---------- CSV Batch Import (Preview & Idempotent Commit) ----------

type ImportPreviewInput struct {
	Filename string            `json:"filename"`
	CSVData  string            `json:"csv_data"`
	Mapping  map[string]string `json:"mapping"`
}

func (s *Service) PreviewImport(u *model.User, in ImportPreviewInput) (*model.ImportRun, error) {
	ws, dom := wsDom(u)
	rawCSV := strings.TrimPrefix(in.CSVData, "\uFEFF") // Strip UTF-8 BOM
	if strings.TrimSpace(rawCSV) == "" {
		return nil, NewError(http.StatusBadRequest, "empty_csv", "CSV content is empty")
	}
	if len(rawCSV) > 10*1024*1024 {
		return nil, NewError(http.StatusRequestEntityTooLarge, "csv_too_large", "CSV exceeds 10 MB limit")
	}
	cr := csv.NewReader(strings.NewReader(rawCSV))
	cr.FieldsPerRecord = -1
	records, err := cr.ReadAll()
	if err != nil || len(records) < 2 {
		return nil, NewError(http.StatusBadRequest, "invalid_csv", "CSV must contain header row and at least one data row")
	}
	if len(records)-1 > 10000 {
		return nil, NewError(http.StatusRequestEntityTooLarge, "too_many_rows", "CSV exceeds 10,000 rows limit")
	}

	headers := make([]string, len(records[0]))
	for i, h := range records[0] {
		headers[i] = strings.TrimSpace(strings.ToLower(h))
	}
	colMap := func(field string) string {
		if in.Mapping != nil {
			if mapped, ok := in.Mapping[field]; ok && mapped != "" {
				return strings.ToLower(strings.TrimSpace(mapped))
			}
		}
		return field
	}

	runID := newID("imp")
	now := nowUTC()
	rowsPreview := make([]model.ImportRowPreview, 0, len(records)-1)
	validCnt, errCnt := 0, 0
	seenSourceKeys := map[string]bool{}

	for idx := 1; idx < len(records); idx++ {
		rec := records[idx]
		rawRow := map[string]string{}
		for ci, h := range headers {
			if ci < len(rec) {
				// Preserve exact string including leading zeros!
				rawRow[h] = strings.TrimSpace(rec[ci])
			}
		}
		get := func(k string) string {
			return rawRow[colMap(k)]
		}
		prodCode := get("product_code")
		styleCode := get("style_code")
		title := get("title")
		brand := get("brand")
		catCode := get("category_code")
		skuCode := get("sku_code")
		color := get("color")
		capacity := get("capacity")
		barcode := get("barcode")
		titleEN := get("title_en")
		matZH := get("material_zh")
		matEN := get("material_en")
		refPriceStr := get("ref_price")

		sourceKey := get("source_key")
		if sourceKey == "" {
			sourceKey = prodCode + "::" + skuCode
		}

		norm := map[string]any{
			"product_code":  prodCode,
			"style_code":    styleCode,
			"title":         title,
			"brand":         brand,
			"category_code": catCode,
			"sku_code":      skuCode,
			"color":         color,
			"capacity":      capacity,
			"barcode":       barcode,
			"title_en":      titleEN,
			"material_zh":   matZH,
			"material_en":   matEN,
			"ref_price":     refPriceStr,
		}
		status := "valid"
		errMsg := ""
		if prodCode == "" || skuCode == "" || title == "" {
			status = "error"
			errMsg = "product_code, sku_code, and title are required"
		} else if err := ValidateBarcode(barcode); err != nil {
			status = "error"
			errMsg = "barcode: " + err.Error()
		} else if seenSourceKeys[sourceKey] {
			status = "duplicate"
			errMsg = "duplicate source_key in file"
		}
		seenSourceKeys[sourceKey] = true
		if status == "valid" {
			validCnt++
		} else {
			errCnt++
		}
		rowsPreview = append(rowsPreview, model.ImportRowPreview{
			RowNum:       idx,
			SourceKey:    sourceKey,
			Raw:          rawRow,
			Normalized:   norm,
			Status:       status,
			ErrorMessage: errMsg,
		})
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	mapBytes, _ := json.Marshal(in.Mapping)
	_, err = tx.Exec(
		`INSERT INTO import_runs(id, workspace_id, domain_id, kind, filename, mapping_json, status, total_rows, valid_rows, error_rows, created_count, updated_count, skipped_count, summary_json, created_by, created_by_name, created_at, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		runID, ws, dom, "products", in.Filename, string(mapBytes), "previewed", len(rowsPreview), validCnt, errCnt, 0, 0, 0, "{}", u.ID, u.Nickname, now, now,
	)
	if err != nil {
		return nil, err
	}
	for _, r := range rowsPreview {
		rb, _ := json.Marshal(r.Raw)
		nb, _ := json.Marshal(r.Normalized)
		_, err = tx.Exec(
			`INSERT INTO import_rows(id, import_run_id, row_num, source_key, raw_json, normalized_json, status, error_message, action_taken)
			 VALUES(?,?,?,?,?,?,?,?,?)`,
			newID("imr"), runID, r.RowNum, r.SourceKey, string(rb), string(nb), r.Status, r.ErrorMessage, "",
		)
		if err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetImport(u, runID)
}

func (s *Service) CommitImport(u *model.User, runID string, reqID string) (*model.ImportRun, error) {
	if u.IsAI || (!u.HasRole("editor") && !u.HasRole("admin")) {
		return nil, NewError(http.StatusForbidden, "forbidden", "Human editor/admin role required to commit CSV import")
	}
	ws, dom := wsDom(u)
	run, err := s.GetImport(u, runID)
	if err != nil {
		return nil, err
	}
	if run.Status == "committed" {
		return run, nil // Idempotent commit
	}
	if run.ErrorRows > 0 {
		return nil, NewDetailsError(http.StatusUnprocessableEntity, "import_has_errors",
			"Cannot commit import batch containing invalid rows; fix errors and re-preview", run)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Ensure default category exists if row omits category_code
	var defaultCatID string
	_ = tx.QueryRow(`SELECT id FROM categories WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at ASC LIMIT 1`, ws, dom).Scan(&defaultCatID)
	attrDefs, _ := s.loadAttrDefMap(tx, ws, dom)

	now := nowUTC()
	createdCnt, updatedCnt, skippedCnt := 0, 0, 0

	for _, row := range run.Rows {
		if row.Status != "valid" {
			skippedCnt++
			continue
		}
		str := func(k string) string {
			v, _ := row.Normalized[k].(string)
			return strings.TrimSpace(v)
		}
		prodCode := str("product_code")
		styleCode := str("style_code")
		title := str("title")
		brand := str("brand")
		catCode := str("category_code")
		skuCode := str("sku_code")
		color := str("color")
		capacity := str("capacity")
		barcode := str("barcode")
		titleEN := str("title_en")
		matZH := str("material_zh")
		matEN := str("material_en")
		refPriceStr := str("ref_price")

		catID := defaultCatID
		if catCode != "" {
			_ = tx.QueryRow(`SELECT id FROM categories WHERE workspace_id = ? AND domain_id = ? AND code = ?`, ws, dom, catCode).Scan(&catID)
			if catID == "" {
				catID = defaultCatID
			}
		}

		// Upsert Product by code (preserving leading-zero styleCode!)
		var prodID string
		err := tx.QueryRow(`SELECT id FROM products WHERE workspace_id = ? AND domain_id = ? AND code = ?`, ws, dom, prodCode).Scan(&prodID)
		if errors.Is(err, sql.ErrNoRows) {
			prodID = newID("prd")
			_, err = tx.Exec(
				`INSERT INTO products(id, workspace_id, domain_id, code, style_code, title, brand, category_id, owner_id, owner_name, status, current_revision_id, current_revision_no, internal_cost_cents, procurement_note, spec_axes_json, row_version, created_by, created_at, updated_at)
				 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
				prodID, ws, dom, prodCode, styleCode, title, brand, catID, u.ID, u.Nickname, "active", "", 0, 0, "", "[]", 1, u.ID, now, now,
			)
			if err != nil {
				return nil, err
			}
			_, _ = tx.Exec(
				`INSERT OR IGNORE INTO product_locales(id, workspace_id, domain_id, product_id, locale, title, subtitle, description_html, description_text, translation_status, source_revision, updated_by, updated_by_name, row_version, created_at, updated_at)
				 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
				newID("ploc"), ws, dom, prodID, "zh-CN", title, "", "", "", "draft", 0, u.ID, u.Nickname, 1, now, now,
			)
		} else if err == nil {
			if styleCode != "" {
				_, _ = tx.Exec(`UPDATE products SET style_code = ?, updated_at = ? WHERE id = ?`, styleCode, now, prodID)
			}
		} else {
			return nil, err
		}

		// Idempotent SKU upsert by sku_code (CA-01: re-importing same rows does NOT duplicate SKUs!)
		vAttrs := map[string]string{}
		if color != "" {
			vAttrs["color"] = color
		}
		if capacity != "" {
			vAttrs["capacity"] = capacity
		}
		vk := canonicalVariantKey(vAttrs)
		vaBytes, _ := json.Marshal(vAttrs)
		var refPriceCents int64
		if f, err := strconv.ParseFloat(refPriceStr, 64); err == nil {
			refPriceCents = int64(f * 100)
		}

		var skuID string
		actionTaken := "created"
		err = tx.QueryRow(`SELECT id FROM skus WHERE workspace_id = ? AND domain_id = ? AND sku_code = ?`, ws, dom, skuCode).Scan(&skuID)
		if errors.Is(err, sql.ErrNoRows) {
			skuID = newID("sku")
			_, err = tx.Exec(
				`INSERT INTO skus(id, workspace_id, domain_id, product_id, sku_code, variant_key, variant_attrs_json, barcode, status, ref_price_cents, currency, row_version, created_at, updated_at)
				 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
				skuID, ws, dom, prodID, skuCode, vk, string(vaBytes), barcode, "active", refPriceCents, "CNY", 1, now, now,
			)
			if err != nil {
				return nil, NewError(http.StatusConflict, "import_sku_conflict", fmt.Sprintf("Row %d SKU conflict: %v", row.RowNum, err))
			}
			createdCnt++
		} else if err == nil {
			// Update barcode / price only if provided; never mutate sku_code
			_, err = tx.Exec(
				`UPDATE skus SET barcode = CASE WHEN ? != '' THEN ? ELSE barcode END, ref_price_cents = CASE WHEN ? > 0 THEN ? ELSE ref_price_cents END, updated_at = ? WHERE id = ?`,
				barcode, barcode, refPriceCents, refPriceCents, now, skuID,
			)
			if err != nil {
				return nil, NewError(http.StatusConflict, "import_barcode_conflict", fmt.Sprintf("Row %d barcode conflict: %v", row.RowNum, err))
			}
			updatedCnt++
			actionTaken = "updated"
		} else {
			return nil, err
		}

		// Upsert SKU localized attribute values
		upsertSKUAttr := func(code, loc, val string) {
			if val == "" {
				return
			}
			def, ok := attrDefs["code:"+code]
			if !ok {
				return
			}
			vb, _ := json.Marshal(val)
			_, _ = tx.Exec(
				`INSERT INTO sku_values(id, workspace_id, domain_id, sku_id, attribute_id, locale, value_json, translation_status, source_version, updated_by, created_at, updated_at)
				 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
				 ON CONFLICT(sku_id, attribute_id, locale) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
				newID("skv"), ws, dom, skuID, def.ID, loc, string(vb), "draft", 1, u.ID, now, now,
			)
		}
		upsertSKUAttr("title_en", "en-US", titleEN)
		upsertSKUAttr("material", "zh-CN", matZH)
		upsertSKUAttr("material", "en-US", matEN)

		_, _ = tx.Exec(`UPDATE import_rows SET action_taken = ? WHERE import_run_id = ? AND row_num = ?`, actionTaken, runID, row.RowNum)
	}

	_, err = tx.Exec(
		`UPDATE import_runs SET status='committed', created_count=?, updated_count=?, skipped_count=?, updated_at=? WHERE id=?`,
		createdCnt, updatedCnt, skippedCnt, now, runID,
	)
	if err != nil {
		return nil, err
	}
	s.recordAudit(tx, ws, dom, "import_run", runID, "commit", u, nil, map[string]any{"created": createdCnt, "updated": updatedCnt, "skipped": skippedCnt}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetImport(u, runID)
}

func (s *Service) GetImport(u *model.User, runID string) (*model.ImportRun, error) {
	ws, dom := wsDom(u)
	var r model.ImportRun
	err := s.db.QueryRow(
		`SELECT id, kind, filename, status, total_rows, valid_rows, error_rows, created_count, updated_count, skipped_count, created_by, created_by_name, created_at, updated_at
		 FROM import_runs WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		runID, ws, dom,
	).Scan(&r.ID, &r.Kind, &r.Filename, &r.Status, &r.TotalRows, &r.ValidRows, &r.ErrorRows, &r.CreatedCount, &r.UpdatedCount, &r.SkippedCount, &r.CreatedBy, &r.CreatedByName, &r.CreatedAt, &r.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Import run not found")
	}
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT row_num, source_key, raw_json, normalized_json, status, error_message, action_taken
		 FROM import_rows WHERE import_run_id = ? ORDER BY row_num ASC`,
		runID,
	)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var ir model.ImportRowPreview
			var rj, nj string
			if rows.Scan(&ir.RowNum, &ir.SourceKey, &rj, &nj, &ir.Status, &ir.ErrorMessage, &ir.ActionTaken) == nil {
				_ = json.Unmarshal([]byte(rj), &ir.Raw)
				_ = json.Unmarshal([]byte(nj), &ir.Normalized)
				r.Rows = append(r.Rows, ir)
			}
		}
	}
	return &r, nil
}

// ---------- Dashboard, Governance, Jobs, Audit, Settings, Templates, TaskLinks ----------

func (s *Service) GetDashboard(u *model.User) (*model.DashboardSummary, error) {
	ws, dom := wsDom(u)
	products, err := s.ListProducts(u, ProductListFilter{Limit: 100})
	if err != nil {
		return nil, err
	}
	d := &model.DashboardSummary{
		StorageQuotaBytes: s.cfg.WorkspaceQuota,
	}
	var compSum float64
	activeCnt := 0
	for _, p := range products {
		d.TotalProducts++
		d.TotalSKUs += p.SKUCount
		if p.Status == "active" {
			d.ActiveProducts++
			activeCnt++
			compSum += p.CompletenessPct
			if p.MissingCount > 0 || p.LicenseIssues > 0 {
				d.MissingDataProducts++
			}
		} else if p.Status == "archived" {
			d.ArchivedProducts++
		}
		if p.CurrentRevisionID != "" {
			d.PublishedProducts++
		}
		d.LicenseIssueCount += p.LicenseIssues
	}
	if activeCnt > 0 {
		d.AvgCompletenessPct = float64(int(compSum/float64(activeCnt)*100+0.5)) / 100.0
	} else {
		d.AvgCompletenessPct = 100.0
	}
	if u.CanViewUnpublished() {
		_ = s.db.QueryRow(`SELECT COUNT(1) FROM product_revisions WHERE workspace_id = ? AND domain_id = ? AND status = 'in_review'`, ws, dom).Scan(&d.PendingReviews)
	}
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM channel_rule_versions WHERE workspace_id = ? AND domain_id = ? AND status = 'published'`, ws, dom).Scan(&d.ChannelRulesCount)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM channel_exports WHERE workspace_id = ? AND domain_id = ? AND status = 'ready'`, ws, dom).Scan(&d.ExportsReady)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM channel_receipts WHERE workspace_id = ? AND domain_id = ? AND status = 'accepted'`, ws, dom).Scan(&d.ExportsAccepted)
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM product_shares WHERE workspace_id = ? AND domain_id = ? AND revoked_at = ''`, ws, dom).Scan(&d.ActiveShares)
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE workspace_id = ? AND domain_id = ?`, ws, dom).Scan(&d.StorageUsedBytes)
	return d, nil
}

func (s *Service) ListDuplicates(u *model.User) ([]model.DuplicateCandidate, error) {
	products, err := s.ListProducts(u, ProductListFilter{Status: "active", Limit: 100})
	if err != nil {
		return nil, err
	}
	out := []model.DuplicateCandidate{}
	for i := 0; i < len(products); i++ {
		for j := i + 1; j < len(products); j++ {
			a, b := products[i], products[j]
			if a.StyleCode != "" && a.StyleCode == b.StyleCode {
				out = append(out, model.DuplicateCandidate{
					ProductAID: a.ID, ProductACode: a.Code, ProductATitle: a.Title,
					ProductBID: b.ID, ProductBCode: b.Code, ProductBTitle: b.Title,
					Reason: "相同内部款号 (" + a.StyleCode + ")",
				})
			} else if strings.EqualFold(a.Title, b.Title) && a.Brand == b.Brand {
				out = append(out, model.DuplicateCandidate{
					ProductAID: a.ID, ProductACode: a.Code, ProductATitle: a.Title,
					ProductBID: b.ID, ProductBCode: b.Code, ProductBTitle: b.Title,
					Reason: "相同品牌与商品名称",
				})
			}
		}
	}
	return out, nil
}

func (s *Service) GetJob(u *model.User, jobID string) (*model.Job, error) {
	ws, dom := wsDom(u)
	var j model.Job
	var cj, rj string
	err := s.db.QueryRow(
		`SELECT id, kind, dedup_key, status, attempts, max_attempts, checkpoint_json, result_json, last_error, created_at, updated_at
		 FROM jobs WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		jobID, ws, dom,
	).Scan(&j.ID, &j.Kind, &j.DedupKey, &j.Status, &j.Attempts, &j.MaxAttempts, &cj, &rj, &j.LastError, &j.CreatedAt, &j.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NewError(http.StatusNotFound, "not_found", "Job not found")
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(cj), &j.Checkpoint)
	_ = json.Unmarshal([]byte(rj), &j.Result)
	return &j, nil
}

func (s *Service) ListAuditEvents(u *model.User, entityType, entityID string, limit int) ([]model.AuditEvent, error) {
	if u.IsAI || !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin role required to inspect audit events")
	}
	ws, dom := wsDom(u)
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	q := `SELECT id, entity_type, entity_id, action, actor_id, actor_name, before_json, after_json, reason, source, request_id, created_at
	      FROM audit_events WHERE workspace_id = ? AND domain_id = ?`
	args := []any{ws, dom}
	if entityType != "" {
		q += ` AND entity_type = ?`
		args = append(args, entityType)
	}
	if entityID != "" {
		q += ` AND entity_id = ?`
		args = append(args, entityID)
	}
	q += ` ORDER BY created_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.AuditEvent{}
	for rows.Next() {
		var ev model.AuditEvent
		if err := rows.Scan(&ev.ID, &ev.EntityType, &ev.EntityID, &ev.Action, &ev.ActorID, &ev.ActorName, &ev.BeforeJSON, &ev.AfterJSON, &ev.Reason, &ev.Source, &ev.RequestID, &ev.CreatedAt); err == nil {
			out = append(out, ev)
		}
	}
	return out, nil
}

func (s *Service) GetSettings(u *model.User) (map[string]any, error) {
	if !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin role required")
	}
	ws, dom := wsDom(u)
	rows, err := s.db.Query(`SELECT key, value_json FROM settings WHERE workspace_id = ? AND domain_id = ?`, ws, dom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]any{
		"default_locale":   s.cfg.DefaultLocale,
		"max_upload_bytes": s.cfg.MaxUploadBytes,
		"workspace_quota":  s.cfg.WorkspaceQuota,
	}
	for rows.Next() {
		var k, vj string
		if rows.Scan(&k, &vj) == nil {
			var v any
			_ = json.Unmarshal([]byte(vj), &v)
			out[k] = v
		}
	}
	return out, nil
}

func (s *Service) UpdateSettings(u *model.User, kv map[string]any, reqID string) (map[string]any, error) {
	if u.IsAI || !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin role required")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	for k, v := range kv {
		vb, _ := json.Marshal(v)
		_, _ = s.db.Exec(
			`INSERT INTO settings(workspace_id, domain_id, key, value_json, updated_by, updated_at) VALUES(?,?,?,?,?,?)
			 ON CONFLICT(workspace_id, domain_id, key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
			ws, dom, k, string(vb), u.ID, now,
		)
	}
	s.recordAudit(s.db, ws, dom, "settings", "workspace", "update", u, nil, kv, "", "ui", reqID)
	return s.GetSettings(u)
}

func (s *Service) ListTemplates(u *model.User) ([]model.Template, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(`SELECT id, code, name, kind, current_version, created_at, updated_at FROM templates WHERE workspace_id = ? AND domain_id = ? ORDER BY code ASC`, ws, dom)
	if err != nil {
		return nil, err
	}
	out := []model.Template{}
	for rows.Next() {
		var t model.Template
		if rows.Scan(&t.ID, &t.Code, &t.Name, &t.Kind, &t.CurrentVersion, &t.CreatedAt, &t.UpdatedAt) == nil {
			out = append(out, t)
		}
	}
	rows.Close()
	for i := range out {
		vRows, err := s.db.Query(`SELECT id, template_id, version_no, schema_json, created_by, created_at FROM template_versions WHERE template_id = ? ORDER BY version_no DESC`, out[i].ID)
		if err == nil {
			for vRows.Next() {
				var tv model.TemplateVersion
				var sj string
				if vRows.Scan(&tv.ID, &tv.TemplateID, &tv.VersionNo, &sj, &tv.CreatedBy, &tv.CreatedAt) == nil {
					_ = json.Unmarshal([]byte(sj), &tv.Schema)
					out[i].Versions = append(out[i].Versions, tv)
				}
			}
			vRows.Close()
		}
	}
	return out, nil
}

func (s *Service) CreateTemplate(u *model.User, code, name, kind string, schema map[string]any, reqID string) (*model.Template, error) {
	if u.IsAI || !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin role required")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	tid := newID("tpl")
	if kind == "" {
		kind = "import_csv"
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`INSERT INTO templates(id, workspace_id, domain_id, code, name, kind, current_version, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		tid, ws, dom, code, name, kind, 1, now, now); err != nil {
		return nil, NewError(http.StatusConflict, "duplicate_template", "Template code already exists")
	}
	sb, _ := json.Marshal(schema)
	_, _ = tx.Exec(`INSERT INTO template_versions(id, template_id, version_no, schema_json, created_by, created_at) VALUES(?,?,?,?,?,?)`,
		newID("tpv"), tid, 1, string(sb), u.ID, now)
	s.recordAudit(tx, ws, dom, "template", tid, "create", u, nil, map[string]any{"code": code, "name": name}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.Template{ID: tid, Code: code, Name: name, Kind: kind, CurrentVersion: 1, CreatedAt: now, UpdatedAt: now}, nil
}

func (s *Service) CreateTemplateVersion(u *model.User, templateID string, schema map[string]any, reqID string) (*model.TemplateVersion, error) {
	if u.IsAI || !u.HasRole("admin") {
		return nil, NewError(http.StatusForbidden, "forbidden", "Admin role required")
	}
	ws, dom := wsDom(u)
	var curVer int
	if err := s.db.QueryRow(`SELECT current_version FROM templates WHERE id = ? AND workspace_id = ? AND domain_id = ?`, templateID, ws, dom).Scan(&curVer); err != nil {
		return nil, NewError(http.StatusNotFound, "not_found", "Template not found")
	}
	nextVer := curVer + 1
	now := nowUTC()
	sb, _ := json.Marshal(schema)
	tvID := newID("tpv")
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, _ = tx.Exec(`INSERT INTO template_versions(id, template_id, version_no, schema_json, created_by, created_at) VALUES(?,?,?,?,?,?)`, tvID, templateID, nextVer, string(sb), u.ID, now)
	_, _ = tx.Exec(`UPDATE templates SET current_version = ?, updated_at = ? WHERE id = ?`, nextVer, now, templateID)
	s.recordAudit(tx, ws, dom, "template_version", tvID, "create", u, nil, map[string]any{"version_no": nextVer}, "", "ui", reqID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.TemplateVersion{ID: tvID, TemplateID: templateID, VersionNo: nextVer, Schema: schema, CreatedBy: u.ID, CreatedAt: now}, nil
}

func (s *Service) LinkTask(u *model.User, entityType, entityID string, taskID int64, taskName, reqID string) (*model.TaskLink, error) {
	if taskID <= 0 {
		return nil, NewError(http.StatusBadRequest, "invalid_task_id", "Real host task_id is required")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	tl := &model.TaskLink{
		ID:         newID("tsk"),
		EntityType: entityType,
		EntityID:   entityID,
		TaskID:     taskID,
		TaskName:   strings.TrimSpace(taskName),
		CreatedBy:  u.ID,
		CreatedAt:  now,
	}
	_, err := s.db.Exec(
		`INSERT INTO task_links(id, workspace_id, domain_id, entity_type, entity_id, task_id, task_name, created_by, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		tl.ID, ws, dom, tl.EntityType, tl.EntityID, tl.TaskID, tl.TaskName, u.ID, now,
	)
	if err != nil {
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, "task_link", tl.ID, "link_task", u, nil, tl, "", "ui", reqID)
	return tl, nil
}

func (s *Service) ListTaskLinks(u *model.User, entityType, entityID string) ([]model.TaskLink, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT id, entity_type, entity_id, task_id, task_name, created_by, created_at
		 FROM task_links WHERE workspace_id = ? AND domain_id = ? AND entity_type = ? AND entity_id = ? ORDER BY created_at DESC`,
		ws, dom, entityType, entityID,
	)
	if err != nil {
		return []model.TaskLink{}, nil
	}
	defer rows.Close()
	out := []model.TaskLink{}
	for rows.Next() {
		var tl model.TaskLink
		if rows.Scan(&tl.ID, &tl.EntityType, &tl.EntityID, &tl.TaskID, &tl.TaskName, &tl.CreatedBy, &tl.CreatedAt) == nil {
			out = append(out, tl)
		}
	}
	return out, nil
}
