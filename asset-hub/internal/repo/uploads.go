package repo

import (
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"

	"github.com/dootask/asset-hub/internal/model"
)

const (
	MaxUploadSizeBytes = 20 * 1024 * 1024 // 20MB
	uploadRoutePrefix  = "/apps/asset-hub/api/uploads"
)

var allowedMimeTypes = map[string]bool{
	"image/jpeg":    true,
	"image/png":     true,
	"image/webp":    true,
	"image/gif":     true,
	"application/pdf": true,
	"text/plain":    true,
	"application/msword": true,
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": true,
	"application/vnd.ms-excel": true,
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": true,
}

var extensionMimeMap = map[string]string{
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".png":  "image/png",
	".webp": "image/webp",
	".gif":  "image/gif",
	".pdf":  "application/pdf",
	".txt":  "text/plain",
	".doc":  "application/msword",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xls":  "application/vnd.ms-excel",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

func resolveUploadExtAndMime(filename, contentType string) (string, string) {
	ext := strings.ToLower(filepath.Ext(filename))
	mime := strings.TrimSpace(strings.Split(contentType, ";")[0])
	if ext == "" && mime != "" {
		for k, v := range extensionMimeMap {
			if v == mime {
				ext = k
				break
			}
		}
	}
	if mime == "" || mime == "application/octet-stream" {
		if m, ok := extensionMimeMap[ext]; ok {
			mime = m
		} else {
			mime = "application/octet-stream"
		}
	}
	return ext, mime
}

func ValidateUpload(filename, contentType string, size int64) string {
	if size > MaxUploadSizeBytes {
		return "文件大小超出限制（最大 20MB）"
	}
	_, mime := resolveUploadExtAndMime(filename, contentType)
	if allowedMimeTypes[mime] {
		return ""
	}
	return "文件类型不被允许，仅支持图片、PDF、Office 文档或纯文本。"
}

func BuildUploadURL(id string) string {
	return uploadRoutePrefix + "/" + url.PathEscape(id)
}

func (s *Store) SaveUpload(filename, contentType string, data []byte) (*model.UploadedFile, error) {
	if err := os.MkdirAll(s.Cfg.UploadDir, 0o755); err != nil {
		return nil, err
	}
	ext, mime := resolveUploadExtAndMime(filename, contentType)
	publicID := uuid.NewString() + ext
	filePath := filepath.Join(s.Cfg.UploadDir, publicID)
	if err := os.WriteFile(filePath, data, 0o644); err != nil {
		return nil, err
	}
	displayName := filename
	if strings.TrimSpace(displayName) == "" {
		displayName = publicID
	}
	meta := struct {
		model.UploadedFile
		StoredName string `json:"storedName"`
	}{
		UploadedFile: model.UploadedFile{
			ID:        publicID,
			URL:       BuildUploadURL(publicID),
			Name:      displayName,
			Size:      int64(len(data)),
			MimeType:  mime,
			CreatedAt: nowISO(),
		},
		StoredName: publicID,
	}
	b, _ := json.MarshalIndent(meta, "", "  ")
	if err := os.WriteFile(filepath.Join(s.Cfg.UploadDir, publicID+".json"), b, 0o644); err != nil {
		return nil, err
	}
	return &meta.UploadedFile, nil
}

func (s *Store) GetUploadRecord(id string) (*model.UploadedFile, []byte, error) {
	normID := filepath.Base(id)
	if normID == "" || normID == "." || normID == ".." || strings.ContainsAny(id, `/\`) {
		return nil, nil, nil
	}
	metaPath := filepath.Join(s.Cfg.UploadDir, normID+".json")
	rawMeta, err := os.ReadFile(metaPath)
	if err != nil {
		return nil, nil, nil
	}
	var rec model.UploadedFile
	if err := json.Unmarshal(rawMeta, &rec); err != nil {
		return nil, nil, nil
	}
	rec.URL = BuildUploadURL(rec.ID)
	data, err := os.ReadFile(filepath.Join(s.Cfg.UploadDir, filepath.Base(rec.ID)))
	if err != nil {
		return nil, nil, nil
	}
	return &rec, data, nil
}
