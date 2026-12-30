package httpapi

import (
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

	"github.com/dootask/qms/internal/model"
	"github.com/google/uuid"
)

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

func (s *Server) handleListAttachments(w http.ResponseWriter, r *http.Request, u *model.User) {
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied to case attachments")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"attachments": s.loadCaseAttachments(c.ID)})
}

func (s *Server) handleUploadAttachment(w http.ResponseWriter, r *http.Request, u *model.User) {
	c, err := s.getCaseByIDOrNo(r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Quality case not found")
		return
	}
	if !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "Access denied")
		return
	}
	if c.Status == model.StatusClosed || c.Status == model.StatusRejected {
		writeError(w, http.StatusUnprocessableEntity, "invalid_state", "Cannot upload attachment to closed or rejected case")
		return
	}

	maxBytes := s.cfg.MaxAttachmentSize
	if maxBytes <= 0 {
		maxBytes = 20 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes+1024*1024)
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "file_too_large", "Attachment exceeds maximum allowed size (20 MB)")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "missing_file", "multipart field 'file' is required")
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
		writeError(w, http.StatusUnprocessableEntity, "magic_check_failed", "附件魔数与扩展名校验失败: "+err.Error())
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

	entityType := strings.TrimSpace(r.FormValue("entity_type"))
	if entityType == "" {
		entityType = "case"
	}
	entityID := strings.TrimSpace(r.FormValue("entity_id"))
	if entityID == "" {
		entityID = c.ID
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
		INSERT INTO attachments (id, case_id, entity_type, entity_id, file_name, stored_name, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		attID, c.ID, entityType, entityID, origName, storedName, mimeType, int64(len(data)), hashHex, u.ID, u.Nickname, now,
	)
	if err != nil {
		_ = os.Remove(fullPath)
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	_ = appendEventTx(tx, c.ID, "attachment.uploaded", u, nil, map[string]any{
		"attachment_id": attID, "file_name": origName, "size_bytes": len(data), "sha256": hashHex,
	}, "上传证据附件: "+origName, r.Header.Get("X-Request-Id"))

	if err := tx.Commit(); err != nil {
		_ = os.Remove(fullPath)
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"attachment": model.Attachment{
			ID: attID, CaseID: c.ID, EntityType: entityType, EntityID: entityID,
			FileName: origName, MimeType: mimeType, SizeBytes: int64(len(data)), SHA256: hashHex,
			UploadedBy: u.ID, UploadedByName: u.Nickname, CreatedAt: now,
		},
	})
}

func (s *Server) handleDownloadAttachment(w http.ResponseWriter, r *http.Request, u *model.User) {
	attID := r.PathValue("id")
	var caseID, fileName, storedName, mimeType string
	err := s.db.QueryRow(`SELECT case_id, file_name, stored_name, mime_type FROM attachments WHERE id = ?`, attID).
		Scan(&caseID, &fileName, &storedName, &mimeType)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Attachment not found")
		return
	}
	c, err := s.getCaseByIDOrNo(caseID)
	if err != nil || !s.canAccessCase(u, c) {
		writeError(w, http.StatusForbidden, "forbidden", "无权访问该质量单附件（权限复核未通过）")
		return
	}
	fullPath := filepath.Join(s.cfg.AttachmentsDir, filepath.Base(storedName))
	data, err := os.ReadFile(fullPath)
	if err != nil {
		writeError(w, http.StatusNotFound, "file_missing", "Attachment file not found on disk")
		return
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", fileName))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
