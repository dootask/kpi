package httpapi

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/dootask/trace/internal/exporter"
	"github.com/dootask/trace/internal/model"
	"github.com/google/uuid"
)

const maxDecompressedZipBudget uint64 = 100 << 20 // 100 MB decompression bomb protection

var allowedAttachmentExts = map[string]bool{
	".jpg":  true,
	".jpeg": true,
	".png":  true,
	".webp": true,
	".pdf":  true,
	".csv":  true,
	".txt":  true,
	".xlsx": true,
	".docx": true,
}

func validateAttachmentMagic(ext string, data []byte) (string, error) {
	if len(data) == 0 {
		return "", fmt.Errorf("empty file")
	}
	head := data
	if len(head) > 512 {
		head = head[:512]
	}
	detected := http.DetectContentType(head)
	switch ext {
	case ".png":
		if len(data) < 8 || !bytes.Equal(data[:8], []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}) {
			return "", fmt.Errorf("invalid PNG magic bytes")
		}
		return "image/png", nil
	case ".jpg", ".jpeg":
		if len(data) < 3 || data[0] != 0xFF || data[1] != 0xD8 || data[2] != 0xFF {
			return "", fmt.Errorf("invalid JPEG magic bytes")
		}
		return "image/jpeg", nil
	case ".webp":
		if len(data) < 12 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WEBP" {
			return "", fmt.Errorf("invalid WEBP magic bytes")
		}
		return "image/webp", nil
	case ".pdf":
		if len(data) < 5 || !bytes.HasPrefix(data, []byte("%PDF-")) {
			return "", fmt.Errorf("invalid PDF magic bytes")
		}
		return "application/pdf", nil
	case ".xlsx", ".docx":
		if len(data) < 4 || !bytes.Equal(data[:4], []byte{0x50, 0x4B, 0x03, 0x04}) {
			return "", fmt.Errorf("invalid Office ZIP magic bytes")
		}
		// Decompression budget check (PRD §0)
		zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if err != nil {
			return "", fmt.Errorf("corrupted Office ZIP archive")
		}
		var totalUncompressed uint64
		for _, f := range zr.File {
			totalUncompressed += f.UncompressedSize64
			if totalUncompressed > maxDecompressedZipBudget {
				return "", fmt.Errorf("archive exceeds decompression budget (100 MB)")
			}
		}
		if ext == ".xlsx" {
			return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", nil
		}
		return "application/vnd.openxmlformats-officedocument.wordprocessingml.document", nil
	case ".csv", ".txt":
		if bytes.IndexByte(head, 0) >= 0 {
			return "", fmt.Errorf("binary content not allowed in text/csv file")
		}
		if !utf8.Valid(head) && !strings.HasPrefix(detected, "text/") {
			return "", fmt.Errorf("invalid text encoding")
		}
		if ext == ".csv" {
			return "text/csv; charset=utf-8", nil
		}
		return "text/plain; charset=utf-8", nil
	default:
		return "", fmt.Errorf("unsupported file extension %s", ext)
	}
}

func (s *Server) loadEntityAttachments(entityType, entityID string) []model.Attachment {
	rows, err := s.db.Query(`
		SELECT id, entity_type, entity_id, file_name, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at
		FROM attachments WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC`, entityType, entityID)
	if err != nil {
		return []model.Attachment{}
	}
	defer rows.Close()
	list := []model.Attachment{}
	for rows.Next() {
		var a model.Attachment
		if rows.Scan(&a.ID, &a.EntityType, &a.EntityID, &a.FileName, &a.MimeType, &a.SizeBytes, &a.SHA256, &a.UploadedBy, &a.UploadedByName, &a.CreatedAt) == nil {
			list = append(list, a)
		}
	}
	return list
}

func (s *Server) handleListLotAttachments(w http.ResponseWriter, r *http.Request, u *model.User) {
	lot, err := s.getLotByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "批次不存在")
		return
	}
	if !canAccessLot(u, lot) {
		writeError(w, http.StatusForbidden, "forbidden", "无权查看该批次附件")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"attachments": s.loadEntityAttachments("lot", lot.ID)})
}

func (s *Server) handleUploadLotAttachment(w http.ResponseWriter, r *http.Request, u *model.User) {
	lot, err := s.getLotByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "批次不存在")
		return
	}
	if !canAccessLot(u, lot) || !u.CanOperateLots() {
		writeError(w, http.StatusForbidden, "forbidden", "无权上传附件")
		return
	}
	maxBytes := s.cfg.MaxAttachmentSize
	if maxBytes <= 0 {
		maxBytes = 20 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes+1024*1024)
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "file_too_large", "单件附件大小超过 20 MB 上限")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "missing_file", "缺少上传文件字段 file")
		return
	}
	defer file.Close()

	origName := filepath.Base(strings.TrimSpace(header.Filename))
	ext := strings.ToLower(filepath.Ext(origName))
	if !allowedAttachmentExts[ext] {
		writeError(w, http.StatusUnprocessableEntity, "unsupported_extension", fmt.Sprintf("不允许上传扩展名 %s（支持 jpg/png/webp/pdf/csv/txt/xlsx/docx）", ext))
		return
	}

	data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
	if err != nil {
		writeError(w, http.StatusBadRequest, "read_error", err.Error())
		return
	}
	if int64(len(data)) > maxBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "file_too_large", "单件附件大小超过 20 MB 上限")
		return
	}
	mimeType, err := validateAttachmentMagic(ext, data)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "magic_check_failed", "附件魔数校验失败: "+err.Error())
		return
	}

	sum := sha256.Sum256(data)
	hashHex := hex.EncodeToString(sum[:])
	attID := uuid.NewString()
	storedName := attID + ext
	if err := os.MkdirAll(s.cfg.AttachmentsDir, 0o755); err != nil {
		writeError(w, http.StatusInternalServerError, "storage_error", err.Error())
		return
	}
	fullPath := filepath.Join(s.cfg.AttachmentsDir, storedName)
	if err := os.WriteFile(fullPath, data, 0o600); err != nil {
		writeError(w, http.StatusInternalServerError, "storage_error", err.Error())
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := beginImmediate(s.db)
	if err != nil {
		_ = os.Remove(fullPath)
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(`
		INSERT INTO attachments (id, entity_type, entity_id, file_name, stored_name, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at)
		VALUES (?, 'lot', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		attID, lot.ID, origName, storedName, mimeType, int64(len(data)), hashHex, u.ID, u.Nickname, now,
	)
	if err != nil {
		_ = os.Remove(fullPath)
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, lot.ID, "attachment.uploaded", "neutral", 0, lot.UOM, "attachment", attID, false, u, now,
		"上传追溯凭证附件: "+origName, nil, map[string]any{"file_name": origName, "sha256": hashHex}, r.Header.Get("X-Request-Id"))
	if err := tx.Commit(); err != nil {
		_ = os.Remove(fullPath)
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"attachment": model.Attachment{
			ID: attID, EntityType: "lot", EntityID: lot.ID, FileName: origName, MimeType: mimeType,
			SizeBytes: int64(len(data)), SHA256: hashHex, UploadedBy: u.ID, UploadedByName: u.Nickname, CreatedAt: now,
		},
	})
}

func (s *Server) handleDownloadAttachment(w http.ResponseWriter, r *http.Request, u *model.User) {
	attID := r.PathValue("id")
	var entityType, entityID, fileName, storedName, mimeType string
	err := s.db.QueryRow(`SELECT entity_type, entity_id, file_name, stored_name, mime_type FROM attachments WHERE id = ?`, attID).
		Scan(&entityType, &entityID, &fileName, &storedName, &mimeType)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "附件不存在")
		return
	}
	if entityType == "lot" {
		lot, err := s.getLotByIDOrNo(entityID)
		if err != nil || !canAccessLot(u, lot) {
			writeError(w, http.StatusForbidden, "forbidden", "无权下载该批次附件（权限复核未通过）")
			return
		}
	}
	fullPath := filepath.Join(s.cfg.AttachmentsDir, filepath.Base(storedName))
	data, err := os.ReadFile(fullPath)
	if err != nil {
		writeError(w, http.StatusNotFound, "file_missing", "附件文件不存在")
		return
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", fileName))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleExportLots(w http.ResponseWriter, r *http.Request, u *model.User) {
	scopeSQL, args := lotScopeSQL(u, "l")
	rows, err := s.db.Query(`SELECT `+lotSelectCols+` FROM lots l WHERE `+scopeSQL+` ORDER BY l.created_at DESC`, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	lots := []model.Lot{}
	for rows.Next() {
		if l, err := scanLot(rows); err == nil {
			lots = append(lots, *l)
		}
	}
	masked := u.IsSupplierOnly() || r.URL.Query().Get("masked") == "1"
	csvData, err := exporter.ExportLotsCSV(lots, exporter.ExportMeta{
		Timezone:      s.cfg.Timezone,
		FilterCaliber: "scope=" + u.SupplierScope + ";count=" + fmt.Sprintf("%d", len(lots)),
		ExportedBy:    u.Nickname,
		Masked:        masked,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "export_error", err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="trace-lots.csv"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(csvData)
}

func (s *Server) handleExportRecall(w http.ResponseWriter, r *http.Request, u *model.User) {
	rc, err := s.getRecallByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "召回单不存在")
		return
	}
	if rc.Impact == nil {
		writeError(w, http.StatusUnprocessableEntity, "not_assessed", "召回单尚未执行影响评估")
		return
	}
	masked := u.IsSupplierOnly() || r.URL.Query().Get("masked") == "1" || r.URL.Query().Get("masked") == "true"
	csvData, err := exporter.ExportRecallImpactCSV(*rc, *rc.Impact, exporter.ExportMeta{
		Timezone:      s.cfg.Timezone,
		FilterCaliber: "recall=" + rc.RecallNo,
		ExportedBy:    u.Nickname,
		Masked:        masked,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "export_error", err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-impact.csv"`, rc.RecallNo))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(csvData)
}

func (s *Server) handleExportAudit(w http.ResponseWriter, r *http.Request, u *model.User) {
	rows, err := s.db.Query(`
		SELECT e.id, e.event_no, e.lot_id, COALESCE(l.lot_no,''), e.event_type, e.direction, e.qty_delta, e.uom,
		       e.ref_type, e.ref_id, e.is_rework, e.actor_id, e.actor_name, e.occurred_at, e.reason,
		       e.before_json, e.after_json, e.request_id, e.created_at
		FROM lot_events e
		LEFT JOIN lots l ON l.id = e.lot_id
		ORDER BY e.occurred_at DESC LIMIT 1000`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	defer rows.Close()
	events := []model.LotEvent{}
	for rows.Next() {
		var ev model.LotEvent
		var rwk int
		if rows.Scan(&ev.ID, &ev.EventNo, &ev.LotID, &ev.LotNo, &ev.EventType, &ev.Direction, &ev.QtyDelta, &ev.UOM,
			&ev.RefType, &ev.RefID, &rwk, &ev.ActorID, &ev.ActorName, &ev.OccurredAt, &ev.Reason,
			&ev.BeforeJSON, &ev.AfterJSON, &ev.RequestID, &ev.CreatedAt) == nil {
			ev.IsRework = rwk == 1
			events = append(events, ev)
		}
	}
	csvData, err := exporter.ExportAuditCSV(events, exporter.ExportMeta{
		Timezone:      s.cfg.Timezone,
		FilterCaliber: "immutable_ledger_events",
		ExportedBy:    u.Nickname,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "export_error", err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="trace-audit-ledger.csv"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(csvData)
}
