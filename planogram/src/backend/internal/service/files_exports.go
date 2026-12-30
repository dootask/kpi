package service

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/draw"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/planogram/internal/model"
)

const maxDerivativeSide = 1280

// detectGPSExif scans raw JPEG/PNG bytes for EXIF/GPS markers so we can truthfully report
// that sensitive GPS EXIF was detected and stripped on derived thumbnails/exports (PL-06).
func detectGPSExif(raw []byte) bool {
	return bytes.Contains(raw, []byte("Exif\x00\x00")) || bytes.Contains(raw, []byte("GPS"))
}

// resizeImageBounded scales an image down cleanly in pure Go if either side exceeds maxSide.
func resizeImageBounded(src image.Image, maxSide int) image.Image {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= 0 || h <= 0 {
		return src
	}
	if w <= maxSide && h <= maxSide {
		dst := image.NewRGBA(image.Rect(0, 0, w, h))
		draw.Draw(dst, dst.Bounds(), src, b.Min, draw.Src)
		return dst
	}
	scale := float64(maxSide) / float64(max(w, h))
	nw := max(1, int(math.Round(float64(w)*scale)))
	nh := max(1, int(math.Round(float64(h)*scale)))
	dst := image.NewRGBA(image.Rect(0, 0, nw, nh))
	for y := 0; y < nh; y++ {
		sy := b.Min.Y + y*h/nh
		for x := 0; x < nw; x++ {
			sx := b.Min.X + x*w/nw
			dst.Set(x, y, src.At(sx, sy))
		}
	}
	return dst
}

// StripExifAndThumb decodes an image and re-encodes it as clean JPEG (stripping ALL APP1/EXIF/GPS segments)
// while clamping maximum dimension to maxDerivativeSide.
func StripExifAndThumb(raw []byte) (outBytes []byte, width, height int, err error) {
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, 0, 0, err
	}
	bounded := resizeImageBounded(img, maxDerivativeSide)
	b := bounded.Bounds()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, bounded, &jpeg.Options{Quality: 82}); err != nil {
		return nil, 0, 0, err
	}
	return buf.Bytes(), b.Dx(), b.Dy(), nil
}

func (s *Service) UploadFile(u *model.User, origName string, raw []byte, storeID, regionID, capturedAt, capturedSource, reqID string) (*model.FileRecord, error) {
	if len(raw) == 0 {
		return nil, errBadRequest("empty_file", "Uploaded file is empty")
	}
	maxBytes := s.cfg.MaxUploadMB * 1024 * 1024
	if int64(len(raw)) > maxBytes {
		return nil, errPayloadTooLarge("file_too_large", fmt.Sprintf("File exceeds single upload limit of %d MB", s.cfg.MaxUploadMB))
	}

	// Validate magic bytes strictly (C4)
	detectedMime := http.DetectContentType(raw)
	allowed := map[string]bool{
		"image/jpeg": true,
		"image/png":  true,
		"image/gif":  true,
		"image/webp": true,
	}
	if !allowed[detectedMime] {
		return nil, errUnprocessable("unsupported_file_type", "Only safe image formats (JPEG, PNG, GIF, WebP) are accepted; detected "+detectedMime)
	}

	ws, dom := wsDom(u)
	// Resolve region from store if provided
	storeID = strings.TrimSpace(storeID)
	regionID = strings.TrimSpace(regionID)
	if storeID != "" {
		var stRegion string
		if err := s.db.QueryRow(`SELECT region_id FROM stores WHERE id = ? AND workspace_id = ? AND domain_id = ?`, storeID, ws, dom).Scan(&stRegion); err == nil {
			if !u.CanAccessRegion(stRegion) {
				return nil, errNotFound("Store not found")
			}
			regionID = stRegion
		}
	}
	if regionID != "" && !u.CanAccessRegion(regionID) {
		return nil, errForbidden("region_forbidden", "Cannot upload files to unauthorized region")
	}

	// Check workspace quota (C4 & PL-06)
	quotaBytes := s.cfg.WorkspaceQuotaMB * 1024 * 1024
	var usedBytes int64
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(size_bytes + derivative_size_bytes), 0) FROM files WHERE workspace_id = ? AND domain_id = ?`, ws, dom).Scan(&usedBytes)
	if usedBytes+int64(len(raw)) > quotaBytes {
		return nil, errPayloadTooLarge("workspace_quota_exceeded", "Workspace attachment storage quota is full; read and export remain available")
	}

	hadGPS := detectGPSExif(raw)
	// Generate EXIF-stripped derivative JPEG
	derivBytes, width, height, derr := StripExifAndThumb(raw)
	exifPolicy := "stripped_on_derivative"
	if derr != nil {
		// WebP or undecodable fallback: only allow if no GPS marker; otherwise reject
		if hadGPS {
			return nil, errUnprocessable("exif_strip_failed", "Unable to strip EXIF metadata from image")
		}
		derivBytes = raw
		exifPolicy = "verified_no_exif"
	}

	sum := sha256.Sum256(raw)
	shaHex := hex.EncodeToString(sum[:])

	id := newID("fil")
	origKey := id + "_orig"
	derivKey := id + "_deriv.jpg"
	origPath := filepath.Join(s.cfg.DataDir, "files", origKey)
	derivPath := filepath.Join(s.cfg.DataDir, "derivatives", derivKey)

	if err := os.WriteFile(origPath, raw, 0o600); err != nil {
		return nil, fmt.Errorf("write original file: %w", err)
	}
	if err := os.WriteFile(derivPath, derivBytes, 0o600); err != nil {
		_ = os.Remove(origPath)
		return nil, fmt.Errorf("write derivative file: %w", err)
	}

	if strings.TrimSpace(capturedSource) == "" {
		capturedSource = "unknown"
	}
	hadGPSInt := 0
	if hadGPS {
		hadGPSInt = 1
	}
	now := nowUTC()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO files(id, workspace_id, domain_id, region_id, store_id, storage_key, derivative_storage_key, orig_name, mime_type, size_bytes, derivative_size_bytes, sha256, width, height, exif_policy, had_gps_exif, captured_at, captured_source, uploaded_by, uploaded_by_name, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, ws, dom, regionID, storeID, origKey, derivKey, filepath.Base(origName), detectedMime, int64(len(raw)), int64(len(derivBytes)), shaHex, width, height, exifPolicy, hadGPSInt, strings.TrimSpace(capturedAt), capturedSource, u.ID, u.Nickname, now,
	)
	if err != nil {
		return nil, err
	}
	if err := s.recordAuditTx(tx, u, "file", id, "upload_file", nil, map[string]any{"orig_name": filepath.Base(origName), "size_bytes": len(raw), "exif_policy": exifPolicy, "had_gps_exif": hadGPS}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	newUsed := usedBytes + int64(len(raw)) + int64(len(derivBytes))
	usagePct := math.Round(float64(newUsed)*10000.0/float64(quotaBytes)) / 100.0

	return &model.FileRecord{
		ID:                  id,
		OrigName:            filepath.Base(origName),
		MimeType:            detectedMime,
		SizeBytes:           int64(len(raw)),
		DerivativeSizeBytes: int64(len(derivBytes)),
		SHA256:              shaHex,
		Width:               width,
		Height:              height,
		RegionID:            regionID,
		StoreID:             storeID,
		ExifPolicy:          exifPolicy,
		HadGPSExif:          hadGPS,
		CapturedAt:          strings.TrimSpace(capturedAt),
		CapturedSource:      capturedSource,
		UploadedBy:          u.ID,
		UploadedByName:      u.Nickname,
		DownloadURL:         fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=derivative", id),
		OriginalURL:         fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=original", id),
		QuotaWarning:        usagePct >= 80.0,
		QuotaUsagePct:       usagePct,
		CreatedAt:           now,
	}, nil
}

func (s *Service) ResolveDownloadFile(u *model.User, fileID, variant string) (fullPath, contentType, downloadName string, err error) {
	ws, dom := wsDom(u)
	var regionID, origKey, derivKey, origName, mimeType string
	qerr := s.db.QueryRow(
		`SELECT region_id, storage_key, derivative_storage_key, orig_name, mime_type
		 FROM files WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		fileID, ws, dom,
	).Scan(&regionID, &origKey, &derivKey, &origName, &mimeType)
	if errors.Is(qerr, sql.ErrNoRows) {
		return "", "", "", errNotFound("File not found")
	}
	if qerr != nil {
		return "", "", "", qerr
	}
	// PL-06: Strict region permission enforcement; unauthorized returns neutral 404
	if regionID != "" && !u.CanAccessRegion(regionID) {
		return "", "", "", errNotFound("File not found")
	}

	if variant == "original" && u.HasRole("admin") {
		p := filepath.Join(s.cfg.DataDir, "files", origKey)
		if _, stErr := os.Stat(p); stErr == nil {
			return p, mimeType, origName, nil
		}
	}
	if derivKey != "" {
		p := filepath.Join(s.cfg.DataDir, "derivatives", derivKey)
		if _, stErr := os.Stat(p); stErr == nil {
			ct := "image/jpeg"
			if strings.HasSuffix(strings.ToLower(derivKey), ".zip") {
				ct = "application/zip"
			} else if strings.HasSuffix(strings.ToLower(derivKey), ".csv") {
				ct = "text/csv; charset=utf-8"
			}
			return p, ct, origName, nil
		}
	}
	p := filepath.Join(s.cfg.DataDir, "files", origKey)
	if _, stErr := os.Stat(p); stErr == nil {
		return p, mimeType, origName, nil
	}
	return "", "", "", errNotFound("File content not found on storage")
}

// CreateExport queues and runs an async export job (planogram_book / visit_report_zip / issue_list_csv).
// Derived EXIF-stripped photos are bundled in ZIP exports, never raw GPS originals (PL-06).
type CreateExportInput struct {
	Kind          string `json:"kind"`
	PlanVersionID string `json:"plan_version_id"`
	VisitID       string `json:"visit_id"`
	RegionID      string `json:"region_id"`
}

func (s *Service) CreateExport(u *model.User, in CreateExportInput, reqID string) (*model.JobRecord, error) {
	if in.Kind != "planogram_book" && in.Kind != "visit_report_zip" && in.Kind != "issue_list_csv" {
		return nil, errUnprocessable("invalid_export_kind", "kind must be planogram_book, visit_report_zip, or issue_list_csv")
	}
	if in.RegionID != "" && !u.CanAccessRegion(in.RegionID) {
		return nil, errNotFound("Region not found")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	jobID := newID("job")
	expID := newID("exp")
	dedupKey := fmt.Sprintf("export:%s:%s:%s:%d", in.Kind, in.VisitID, in.PlanVersionID, time.Now().UnixNano())

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	payload := marshalJSON(in)
	_, err = tx.Exec(
		`INSERT INTO jobs(id, workspace_id, domain_id, kind, dedup_key, payload_json, status, attempts, max_attempts, created_by, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, 'queued', 0, 3, ?, ?, ?)`,
		jobID, ws, dom, "export_"+in.Kind, dedupKey, payload, u.ID, now, now,
	)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(
		`INSERT INTO export_runs(id, workspace_id, domain_id, kind, filter_json, status, job_id, created_by, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
		expID, ws, dom, in.Kind, payload, jobID, u.ID, now, now,
	)
	if err != nil {
		return nil, err
	}
	if err := s.recordAuditTx(tx, u, "export_run", expID, "create_export", nil, in, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	// Execute synchronously in background goroutine (or inline-ready quickly)
	userCopy := *u
	go s.runExportJob(jobID, expID, &userCopy, in)

	return &model.JobRecord{
		ID:        jobID,
		Kind:      "export_" + in.Kind,
		Status:    "queued",
		CreatedAt: now,
		UpdatedAt: now,
	}, nil
}

func (s *Service) runExportJob(jobID, expID string, u *model.User, in CreateExportInput) {
	ws, dom := wsDom(u)
	_, _ = s.db.Exec(`UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = ? WHERE id = ?`, nowUTC(), jobID)

	fileID, err := s.buildExportFile(ws, dom, u, in)
	if err != nil {
		_, _ = s.db.Exec(`UPDATE jobs SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?`, err.Error(), nowUTC(), jobID)
		_, _ = s.db.Exec(`UPDATE export_runs SET status = 'failed', updated_at = ? WHERE id = ?`, nowUTC(), expID)
		return
	}
	resJSON := marshalJSON(map[string]string{
		"file_id":      fileID,
		"download_url": fmt.Sprintf("/apps/planogram/api/files/%s/download?variant=derivative", fileID),
	})
	_, _ = s.db.Exec(`UPDATE jobs SET status = 'completed', result_json = ?, updated_at = ? WHERE id = ?`, resJSON, nowUTC(), jobID)
	_, _ = s.db.Exec(`UPDATE export_runs SET status = 'ready', file_id = ?, updated_at = ? WHERE id = ?`, fileID, nowUTC(), expID)
}

func (s *Service) buildExportFile(ws, dom string, u *model.User, in CreateExportInput) (string, error) {
	var buf bytes.Buffer
	fileExt := ".csv"
	mimeType := "text/csv; charset=utf-8"
	origName := "planogram_export.csv"
	regScope := in.RegionID

	switch in.Kind {
	case "visit_report_zip":
		fileExt = ".zip"
		mimeType = "application/zip"
		origName = "visit_report_" + time.Now().UTC().Format("20060102_150405") + ".zip"
		zw := zip.NewWriter(&buf)

		// 1. Summary CSV inside ZIP (with UTF-8 BOM & formula-injection safe cells)
		var csvBuf bytes.Buffer
		csvBuf.Write([]byte{0xEF, 0xBB, 0xBF})
		cw := csv.NewWriter(&csvBuf)
		_ = cw.Write([]string{"VisitID", "StoreCode", "StoreName", "PlanCode", "PlanVersion", "Status", "RawCompliancePct", "PostFixCompliancePct", "UnverifiedSlots", "SlotKey", "ItemName", "Result", "ActualFacings", "PhotoFile"})

		visits, err := s.ListVisits(u, in.RegionID, "", "")
		if err != nil {
			return "", err
		}
		usedNames := make(map[string]int)
		for _, vSummary := range visits {
			if in.VisitID != "" && vSummary.ID != in.VisitID {
				continue
			}
			v, err := s.GetVisit(u, vSummary.ID)
			if err != nil {
				continue
			}
			if regScope == "" {
				regScope = v.RegionID
			}
			for _, c := range v.Checks {
				photoNames := make([]string, 0, len(c.Photos))
				for idx, p := range c.Photos {
					// Always pull EXIF-stripped derivative (PL-06) & never overwrite by filename
					var derivKey string
					_ = s.db.QueryRow(`SELECT derivative_storage_key FROM files WHERE id = ?`, p.FileID).Scan(&derivKey)
					if derivKey == "" {
						continue
					}
					derivBytes, rerr := os.ReadFile(filepath.Join(s.cfg.DataDir, "derivatives", derivKey))
					if rerr != nil {
						continue
					}
					baseName := fmt.Sprintf("photos/%s_%s_%s_%d_%s.jpg", v.StoreCode, c.SlotKey, p.Kind, idx+1, p.FileID)
					usedNames[baseName]++
					if usedNames[baseName] > 1 {
						baseName = fmt.Sprintf("photos/%s_%s_%d_%d.jpg", v.StoreCode, c.SlotKey, idx+1, usedNames[baseName])
					}
					fw, ferr := zw.Create(baseName)
					if ferr == nil {
						_, _ = fw.Write(derivBytes)
						photoNames = append(photoNames, baseName)
					}
				}
				_ = cw.Write([]string{
					sanitizeCSVCell(v.ID),
					sanitizeCSVCell(v.StoreCode),
					sanitizeCSVCell(v.StoreName),
					sanitizeCSVCell(v.PlanCode),
					strconv.Itoa(v.PlanVersionNo),
					v.Status,
					fmt.Sprintf("%.2f%%", v.RawCompliancePct),
					fmt.Sprintf("%.2f%%", v.PostFixCompliancePct),
					strconv.Itoa(v.RawUnverifiedSlots),
					sanitizeCSVCell(c.SlotKey),
					sanitizeCSVCell(c.ItemName),
					c.Result,
					strconv.Itoa(c.ActualFacings),
					sanitizeCSVCell(strings.Join(photoNames, ";")),
				})
			}
		}
		cw.Flush()
		if w, err := zw.Create("visit_report.csv"); err == nil {
			_, _ = w.Write(csvBuf.Bytes())
		}
		_ = zw.Close()

	case "issue_list_csv":
		origName = "display_issues_" + time.Now().UTC().Format("20060102_150405") + ".csv"
		buf.Write([]byte{0xEF, 0xBB, 0xBF})
		cw := csv.NewWriter(&buf)
		_ = cw.Write([]string{"IssueID", "StoreName", "FixtureCode", "SlotKey", "ItemName", "Reason", "Status", "Owner", "DueAt", "ReplenishmentRef"})
		issues, err := s.ListDisplayIssues(u, in.RegionID, "")
		if err != nil {
			return "", err
		}
		for _, iss := range issues {
			_ = cw.Write([]string{
				sanitizeCSVCell(iss.ID),
				sanitizeCSVCell(iss.StoreName),
				sanitizeCSVCell(iss.FixtureCode),
				sanitizeCSVCell(iss.SlotKey),
				sanitizeCSVCell(iss.ItemName),
				iss.Reason,
				iss.Status,
				sanitizeCSVCell(iss.OwnerName),
				iss.DueAt,
				sanitizeCSVCell(iss.ReplenishmentRef),
			})
		}
		cw.Flush()

	default: // planogram_book
		origName = "planogram_book_" + time.Now().UTC().Format("20060102_150405") + ".csv"
		buf.Write([]byte{0xEF, 0xBB, 0xBF})
		cw := csv.NewWriter(&buf)
		_ = cw.Write([]string{"PlanCode", "PlanName", "Version", "StoreType", "Status", "SlotKey", "Level", "ItemKey", "ItemName", "Orientation", "Facings", "TotalWidthMM", "Required"})
		plans, err := s.ListPlanVersions(u, "", "")
		if err != nil {
			return "", err
		}
		for _, pSum := range plans {
			if in.PlanVersionID != "" && pSum.ID != in.PlanVersionID {
				continue
			}
			pv, err := s.GetPlanVersion(u, pSum.ID)
			if err != nil {
				continue
			}
			for _, pl := range pv.Placements {
				itemKey, itemName := "", ""
				if pl.Item != nil {
					itemKey = pl.Item.ExternalKey
					itemName = pl.Item.Name
				}
				_ = cw.Write([]string{
					sanitizeCSVCell(pv.Code),
					sanitizeCSVCell(pv.Name),
					strconv.Itoa(pv.VersionNo),
					sanitizeCSVCell(pv.StoreType),
					pv.Status,
					sanitizeCSVCell(pl.SlotKey),
					strconv.Itoa(pl.ShelfLevel),
					sanitizeCSVCell(itemKey),
					sanitizeCSVCell(itemName),
					pl.Orientation,
					strconv.Itoa(pl.Facings),
					strconv.Itoa(pl.TotalWidthMM),
					strconv.FormatBool(pl.Required),
				})
			}
		}
		cw.Flush()
	}

	raw := buf.Bytes()
	id := newID("fil")
	key := id + fileExt
	if err := os.WriteFile(filepath.Join(s.cfg.DataDir, "derivatives", key), raw, 0o600); err != nil {
		return "", err
	}
	sum := sha256.Sum256(raw)
	now := nowUTC()
	_, err := s.db.Exec(
		`INSERT INTO files(id, workspace_id, domain_id, region_id, store_id, storage_key, derivative_storage_key, orig_name, mime_type, size_bytes, derivative_size_bytes, sha256, exif_policy, uploaded_by, uploaded_by_name, created_at)
		 VALUES(?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, 'export_clean', ?, ?, ?)`,
		id, ws, dom, regScope, key, key, origName, mimeType, int64(len(raw)), int64(len(raw)), hex.EncodeToString(sum[:]), u.ID, u.Nickname, now,
	)
	if err != nil {
		return "", err
	}
	return id, nil
}

func (s *Service) GetJob(u *model.User, jobID string) (*model.JobRecord, error) {
	ws, dom := wsDom(u)
	var j model.JobRecord
	err := s.db.QueryRow(
		`SELECT id, kind, status, attempts, result_json, last_error, created_at, updated_at
		 FROM jobs WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		jobID, ws, dom,
	).Scan(&j.ID, &j.Kind, &j.Status, &j.Attempts, &j.ResultJSON, &j.LastError, &j.CreatedAt, &j.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("Job not found")
	}
	if err != nil {
		return nil, err
	}
	var res map[string]string
	if json.Unmarshal([]byte(j.ResultJSON), &res) == nil {
		j.FileID = res["file_id"]
		j.DownloadURL = res["download_url"]
	}
	return &j, nil
}

func (s *Service) ResumePendingJobs() int {
	rows, err := s.db.Query(`SELECT id FROM jobs WHERE status IN ('queued','running') AND attempts < max_attempts`)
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
	for _, id := range ids {
		_, _ = s.db.Exec(`UPDATE jobs SET status = 'failed', last_error = 'interrupted_by_restart_retryable', updated_at = ? WHERE id = ?`, nowUTC(), id)
	}
	return len(ids)
}

// CSV Import Preview & Commit (C4)
type PreviewImportInput struct {
	Kind     string `json:"kind"` // stores | items
	Filename string `json:"filename"`
	CSVText  string `json:"csv_text"`
}

func (s *Service) PreviewImport(u *model.User, in PreviewImportInput) (*model.ImportRun, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Merchandiser or administrator role required for imports")
	}
	if in.Kind != "stores" && in.Kind != "items" {
		return nil, errUnprocessable("invalid_import_kind", "kind must be stores or items")
	}
	csvBody := strings.TrimPrefix(in.CSVText, "\uFEFF")
	r := csv.NewReader(strings.NewReader(csvBody))
	r.FieldsPerRecord = -1
	headers, err := r.Read()
	if err != nil {
		return nil, errUnprocessable("invalid_csv", "CSV header row could not be parsed")
	}
	for i := range headers {
		headers[i] = strings.ToLower(strings.TrimSpace(headers[i]))
	}

	ws, dom := wsDom(u)
	runID := newID("imp")
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO import_runs(id, workspace_id, domain_id, kind, filename, status, created_by, created_by_name, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, 'previewed', ?, ?, ?, ?)`,
		runID, ws, dom, in.Kind, strings.TrimSpace(in.Filename), u.ID, u.Nickname, now, now,
	)
	if err != nil {
		return nil, err
	}

	var rowsOut []model.ImportRow
	total, valid, errCnt := 0, 0, 0
	rowNum := 1
	for {
		rec, rerr := r.Read()
		if errors.Is(rerr, io.EOF) {
			break
		}
		if rerr != nil {
			errCnt++
			total++
			continue
		}
		rowNum++
		total++
		m := make(map[string]string)
		for idx, h := range headers {
			if idx < len(rec) {
				m[h] = strings.TrimSpace(rec[idx])
			}
		}
		status := "valid"
		errMsg := ""
		sourceKey := ""
		if in.Kind == "stores" {
			sourceKey = m["code"]
			if m["code"] == "" || m["name"] == "" || m["store_type"] == "" || m["region_id"] == "" {
				status = "error"
				errMsg = "Missing required columns: code, name, store_type, region_id"
			}
		} else {
			sourceKey = m["external_key"]
			if m["external_key"] == "" || m["name"] == "" {
				status = "error"
				errMsg = "Missing required columns: external_key, name"
			}
		}
		if status == "valid" {
			valid++
		} else {
			errCnt++
		}
		rid := newID("irw")
		rawJSON := marshalJSON(m)
		_, _ = tx.Exec(
			`INSERT INTO import_rows(id, import_run_id, row_num, source_key, raw_json, normalized_json, status, error_message)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
			rid, runID, rowNum, sourceKey, rawJSON, rawJSON, status, errMsg,
		)
		rowsOut = append(rowsOut, model.ImportRow{
			ID:             rid,
			RowNum:         rowNum,
			SourceKey:      sourceKey,
			RawJSON:        rawJSON,
			NormalizedJSON: rawJSON,
			Status:         status,
			ErrorMessage:   errMsg,
		})
	}

	_, _ = tx.Exec(`UPDATE import_runs SET total_rows = ?, valid_rows = ?, error_rows = ?, updated_at = ? WHERE id = ?`, total, valid, errCnt, now, runID)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.ImportRun{
		ID:        runID,
		Kind:      in.Kind,
		Filename:  strings.TrimSpace(in.Filename),
		Status:    "previewed",
		TotalRows: total,
		ValidRows: valid,
		ErrorRows: errCnt,
		Rows:      rowsOut,
		CreatedAt: now,
		UpdatedAt: now,
	}, nil
}

func (s *Service) CommitImport(u *model.User, runID, reqID string) (*model.ImportRun, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Merchandiser or administrator role required")
	}
	run, err := s.GetImport(u, runID)
	if err != nil {
		return nil, err
	}
	if run.Status == "committed" {
		return run, nil
	}
	if run.ErrorRows > 0 {
		return nil, errUnprocessable("import_has_errors", "Fix CSV row errors before committing import")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	created, skipped := 0, 0
	for _, row := range run.Rows {
		if row.Status != "valid" {
			skipped++
			continue
		}
		var m map[string]string
		_ = json.Unmarshal([]byte(row.NormalizedJSON), &m)
		if run.Kind == "stores" {
			tz := m["timezone"]
			if tz == "" {
				tz = "Asia/Shanghai"
			}
			regName := m["region_name"]
			if regName == "" {
				regName = m["region_id"]
			}
			res, err := tx.Exec(
				`INSERT OR IGNORE INTO stores(id, workspace_id, domain_id, code, name, store_type, region_id, region_name, timezone, status, row_version, created_at, updated_at)
				 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
				newID("store"), ws, dom, m["code"], m["name"], m["store_type"], m["region_id"], regName, tz, now, now,
			)
			if err != nil {
				return nil, err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				created++
				_, _ = tx.Exec(`UPDATE import_rows SET action_taken = 'created' WHERE id = ?`, row.ID)
			} else {
				skipped++
				_, _ = tx.Exec(`UPDATE import_rows SET action_taken = 'skipped_existing' WHERE id = ?`, row.ID)
			}
		} else {
			w, _ := strconv.Atoi(m["width_mm"])
			h, _ := strconv.Atoi(m["height_mm"])
			d, _ := strconv.Atoi(m["depth_mm"])
			dimSt := "unverified"
			if w > 0 && h > 0 && d > 0 {
				dimSt = "verified"
			}
			res, err := tx.Exec(
				`INSERT OR IGNORE INTO display_items(id, workspace_id, domain_id, source, external_key, name, brand, category, width_mm, height_mm, depth_mm, dimension_status, tags_json, color, row_version, created_at, updated_at)
				 VALUES(?, ?, ?, 'csv_import', ?, ?, ?, ?, ?, ?, ?, ?, '[]', '#0F766E', 1, ?, ?)`,
				newID("item"), ws, dom, m["external_key"], m["name"], m["brand"], m["category"], w, h, d, dimSt, now, now,
			)
			if err != nil {
				return nil, err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				created++
				_, _ = tx.Exec(`UPDATE import_rows SET action_taken = 'created' WHERE id = ?`, row.ID)
			} else {
				skipped++
				_, _ = tx.Exec(`UPDATE import_rows SET action_taken = 'skipped_existing' WHERE id = ?`, row.ID)
			}
		}
	}
	_, _ = tx.Exec(`UPDATE import_runs SET status = 'committed', created_count = ?, skipped_count = ?, updated_at = ? WHERE id = ?`, created, skipped, now, runID)
	if err := s.recordAuditTx(tx, u, "import_run", runID, "commit_import", nil, map[string]int{"created": created, "skipped": skipped}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetImport(u, runID)
}

func (s *Service) GetImport(u *model.User, runID string) (*model.ImportRun, error) {
	ws, dom := wsDom(u)
	var run model.ImportRun
	err := s.db.QueryRow(
		`SELECT id, kind, filename, status, total_rows, valid_rows, error_rows, created_count, updated_count, skipped_count, created_at, updated_at
		 FROM import_runs WHERE id = ? AND workspace_id = ? AND domain_id = ?`,
		runID, ws, dom,
	).Scan(&run.ID, &run.Kind, &run.Filename, &run.Status, &run.TotalRows, &run.ValidRows, &run.ErrorRows, &run.CreatedCount, &run.UpdatedCount, &run.SkippedCount, &run.CreatedAt, &run.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("Import run not found")
	}
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(`SELECT id, row_num, source_key, raw_json, normalized_json, status, error_message, action_taken FROM import_rows WHERE import_run_id = ? ORDER BY row_num ASC`, runID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var r model.ImportRow
			if rows.Scan(&r.ID, &r.RowNum, &r.SourceKey, &r.RawJSON, &r.NormalizedJSON, &r.Status, &r.ErrorMessage, &r.ActionTaken) == nil {
				run.Rows = append(run.Rows, r)
			}
		}
	}
	return &run, nil
}

// Settings & Role Bindings + Templates (C5)
func (s *Service) GetSettings(u *model.User) (map[string]any, error) {
	if !u.HasRole("admin") {
		return nil, errForbidden("forbidden", "Administrator role required for workspace settings")
	}
	ws, dom := wsDom(u)
	kv := make(map[string]any)
	rows, err := s.db.Query(`SELECT key, value_json FROM settings WHERE workspace_id = ? AND domain_id = ?`, ws, dom)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var k, vj string
			if rows.Scan(&k, &vj) == nil {
				var v any
				if json.Unmarshal([]byte(vj), &v) == nil {
					kv[k] = v
				}
			}
		}
	}
	bindings := make([]model.RoleBinding, 0)
	brows, err := s.db.Query(`SELECT id, user_id, user_name, role, region_ids_json, store_ids_json, created_at, updated_at FROM role_bindings WHERE workspace_id = ? AND domain_id = ? ORDER BY user_id ASC`, ws, dom)
	if err == nil {
		defer brows.Close()
		for brows.Next() {
			var rb model.RoleBinding
			var regJ, stJ string
			if brows.Scan(&rb.ID, &rb.UserID, &rb.UserName, &rb.Role, &regJ, &stJ, &rb.CreatedAt, &rb.UpdatedAt) == nil {
				_ = json.Unmarshal([]byte(regJ), &rb.RegionIDs)
				_ = json.Unmarshal([]byte(stJ), &rb.StoreIDs)
				bindings = append(bindings, rb)
			}
		}
	}
	var usedBytes int64
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(size_bytes + derivative_size_bytes), 0) FROM files WHERE workspace_id = ? AND domain_id = ?`, ws, dom).Scan(&usedBytes)
	quotaBytes := s.cfg.WorkspaceQuotaMB * 1024 * 1024
	return map[string]any{
		"settings":          kv,
		"role_bindings":     bindings,
		"max_upload_mb":     s.cfg.MaxUploadMB,
		"workspace_quota_mb": s.cfg.WorkspaceQuotaMB,
		"storage_used_bytes": usedBytes,
		"storage_usage_pct": math.Round(float64(usedBytes)*10000.0/float64(quotaBytes)) / 100.0,
	}, nil
}

type UpdateSettingsInput struct {
	Settings     map[string]any       `json:"settings"`
	RoleBindings []model.RoleBinding  `json:"role_bindings"`
}

func (s *Service) UpdateSettings(u *model.User, in UpdateSettingsInput, reqID string) (map[string]any, error) {
	if !u.HasRole("admin") {
		return nil, errForbidden("forbidden", "Administrator role required")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	for k, v := range in.Settings {
		_, err = tx.Exec(
			`INSERT INTO settings(workspace_id, domain_id, key, value_json, updated_by, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?)
			 ON CONFLICT(workspace_id, domain_id, key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
			ws, dom, k, marshalJSON(v), u.ID, now,
		)
		if err != nil {
			return nil, err
		}
	}
	if in.RoleBindings != nil {
		for _, rb := range in.RoleBindings {
			if rb.UserID <= 0 || rb.Role == "" {
				continue
			}
			regs := rb.RegionIDs
			if len(regs) == 0 {
				regs = []string{"east-china"}
			}
			sts := rb.StoreIDs
			if sts == nil {
				sts = []string{}
			}
			_, err = tx.Exec(
				`INSERT INTO role_bindings(id, workspace_id, domain_id, user_id, user_name, role, region_ids_json, store_ids_json, row_version, created_at, updated_at)
				 VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
				 ON CONFLICT(workspace_id, domain_id, user_id, role) DO UPDATE SET user_name = excluded.user_name, region_ids_json = excluded.region_ids_json, store_ids_json = excluded.store_ids_json, updated_at = excluded.updated_at`,
				newID("rb"), ws, dom, rb.UserID, rb.UserName, rb.Role, marshalJSON(regs), marshalJSON(sts), now, now,
			)
			if err != nil {
				return nil, err
			}
		}
	}
	if err := s.recordAuditTx(tx, u, "settings", "workspace", "update_settings", nil, in, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSettings(u)
}

func (s *Service) ListTemplates(u *model.User) ([]model.Template, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(`SELECT id, code, name, kind, current_version, created_at, updated_at FROM templates WHERE workspace_id = ? AND domain_id = ? ORDER BY code ASC`, ws, dom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Template, 0)
	for rows.Next() {
		var t model.Template
		if rows.Scan(&t.ID, &t.Code, &t.Name, &t.Kind, &t.CurrentVersion, &t.CreatedAt, &t.UpdatedAt) == nil {
			out = append(out, t)
		}
	}
	rows.Close()
	for i := range out {
		vrows, verr := s.db.Query(`SELECT id, template_id, version_no, schema_json, created_by, created_at FROM template_versions WHERE template_id = ? ORDER BY version_no DESC`, out[i].ID)
		if verr == nil {
			for vrows.Next() {
				var tv model.TemplateVersion
				if vrows.Scan(&tv.ID, &tv.TemplateID, &tv.VersionNo, &tv.SchemaJSON, &tv.CreatedBy, &tv.CreatedAt) == nil {
					out[i].Versions = append(out[i].Versions, tv)
				}
			}
			vrows.Close()
		}
	}
	return out, nil
}

type CreateTemplateInput struct {
	Code       string `json:"code"`
	Name       string `json:"name"`
	Kind       string `json:"kind"`
	SchemaJSON string `json:"schema_json"`
}

func (s *Service) CreateTemplate(u *model.User, in CreateTemplateInput, reqID string) (*model.Template, error) {
	if !u.HasRole("admin") {
		return nil, errForbidden("forbidden", "Administrator role required")
	}
	ws, dom := wsDom(u)
	now := nowUTC()
	tid := newID("tpl")
	if strings.TrimSpace(in.Code) == "" || strings.TrimSpace(in.Name) == "" {
		return nil, errUnprocessable("validation_error", "code and name are required")
	}
	kind := strings.TrimSpace(in.Kind)
	if kind == "" {
		kind = "import_csv"
	}
	schema := strings.TrimSpace(in.SchemaJSON)
	if schema == "" {
		schema = "{}"
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`INSERT INTO templates(id, workspace_id, domain_id, code, name, kind, current_version, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, 1, ?, ?)`, tid, ws, dom, in.Code, in.Name, kind, now, now)
	if err != nil {
		return nil, err
	}
	tvid := newID("tpv")
	_, err = tx.Exec(`INSERT INTO template_versions(id, template_id, version_no, schema_json, created_by, created_at) VALUES(?, ?, 1, ?, ?, ?)`, tvid, tid, schema, u.ID, now)
	if err != nil {
		return nil, err
	}
	if err := s.recordAuditTx(tx, u, "template", tid, "create_template", nil, in, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.Template{
		ID:             tid,
		Code:           in.Code,
		Name:           in.Name,
		Kind:           kind,
		CurrentVersion: 1,
		Versions:       []model.TemplateVersion{{ID: tvid, TemplateID: tid, VersionNo: 1, SchemaJSON: schema, CreatedBy: u.ID, CreatedAt: now}},
		CreatedAt:      now,
		UpdatedAt:      now,
	}, nil
}

func (s *Service) CreateTemplateVersion(u *model.User, templateID, schemaJSON, reqID string) (*model.TemplateVersion, error) {
	if !u.HasRole("admin") {
		return nil, errForbidden("forbidden", "Administrator role required")
	}
	ws, dom := wsDom(u)
	var curVer int
	err := s.db.QueryRow(`SELECT current_version FROM templates WHERE id = ? AND workspace_id = ? AND domain_id = ?`, templateID, ws, dom).Scan(&curVer)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("Template not found")
	}
	if err != nil {
		return nil, err
	}
	nextVer := curVer + 1
	now := nowUTC()
	tvid := newID("tpv")
	if strings.TrimSpace(schemaJSON) == "" {
		schemaJSON = "{}"
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`INSERT INTO template_versions(id, template_id, version_no, schema_json, created_by, created_at) VALUES(?, ?, ?, ?, ?, ?)`, tvid, templateID, nextVer, schemaJSON, u.ID, now)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(`UPDATE templates SET current_version = ?, updated_at = ? WHERE id = ?`, nextVer, now, templateID)
	if err != nil {
		return nil, err
	}
	if err := s.recordAuditTx(tx, u, "template", templateID, "create_template_version", nil, map[string]int{"version_no": nextVer}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &model.TemplateVersion{
		ID:         tvid,
		TemplateID: templateID,
		VersionNo:  nextVer,
		SchemaJSON: schemaJSON,
		CreatedBy:  u.ID,
		CreatedAt:  now,
	}, nil
}
