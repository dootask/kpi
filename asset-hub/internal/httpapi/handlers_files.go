package httpapi

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
)

const maxFilesPerRequest = 10

func (s *Server) handleCreateDownloadLink(w http.ResponseWriter, r *http.Request) {
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PATH", "不支持下载该地址")
		return
	}
	pathStr, _ := body["path"].(string)
	if !serviceIsDownloadablePath(pathStr) {
		writeError(w, http.StatusBadRequest, "INVALID_PATH", "不支持下载该地址")
		return
	}
	link := s.downloads.Create(pathStr, r)
	writeJSON(w, http.StatusOK, map[string]any{
		"data": map[string]any{"url": link},
	})
}

func serviceIsDownloadablePath(p string) bool {
	if strings.Contains(p, "..") || strings.Contains(p, "//") {
		return false
	}
	if strings.HasPrefix(p, "/apps/asset-hub/api/") && !strings.HasPrefix(p, "/apps/asset-hub/api/downloads/") {
		return true
	}
	if strings.HasPrefix(p, "/api/") && !strings.HasPrefix(p, "/api/downloads/") {
		return true
	}
	return false
}

func (s *Server) handleServeDownloadLink(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !s.downloads.Serve(id, s, w, r) {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "下载链接已失效，请重新下载")
	}
}

func (s *Server) handleUpload(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "FILE_REQUIRED", "请上传至少一个文件。")
		return
	}
	defer func() {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
	}()

	files := append(r.MultipartForm.File["files"], r.MultipartForm.File["file"]...)
	if len(files) == 0 {
		writeError(w, http.StatusBadRequest, "FILE_REQUIRED", "请上传至少一个文件。")
		return
	}
	if len(files) > maxFilesPerRequest {
		writeError(w, http.StatusBadRequest, "TOO_MANY_FILES", fmt.Sprintf("单次最多上传 %d 个文件。", maxFilesPerRequest))
		return
	}

	uploads := make([]model.UploadedFile, 0, len(files))
	var errs []string
	for _, fh := range files {
		displayName := fh.Filename
		if displayName == "" {
			displayName = "文件"
		}
		ct := fh.Header.Get("Content-Type")
		if msg := repo.ValidateUpload(fh.Filename, ct, fh.Size); msg != "" {
			errs = append(errs, fmt.Sprintf("%s: %s", displayName, msg))
			continue
		}
		f, err := fh.Open()
		if err != nil {
			errs = append(errs, fmt.Sprintf("%s: %s", displayName, err.Error()))
			continue
		}
		data, err := io.ReadAll(io.LimitReader(f, repo.MaxUploadSizeBytes+1))
		f.Close()
		if err != nil {
			errs = append(errs, fmt.Sprintf("%s: %s", displayName, err.Error()))
			continue
		}
		if int64(len(data)) > repo.MaxUploadSizeBytes {
			errs = append(errs, fmt.Sprintf("%s: 文件大小超出限制（最大 20MB）", displayName))
			continue
		}
		rec, err := s.store.SaveUpload(fh.Filename, ct, data)
		if err != nil {
			errs = append(errs, fmt.Sprintf("%s: %s", displayName, err.Error()))
			continue
		}
		uploads = append(uploads, *rec)
	}

	if len(uploads) == 0 {
		msg := strings.Join(errs, "；")
		if msg == "" {
			msg = "上传失败，请稍后重试。"
		}
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error":   "UPLOAD_FAILED",
			"message": msg,
			"errors":  errs,
		})
		return
	}

	resp := map[string]any{"data": uploads}
	if len(errs) > 0 {
		resp["errors"] = errs
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleGetUpload(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	rec, data, err := s.store.GetUploadRecord(id)
	if err != nil || rec == nil || data == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "文件不存在或已被删除。")
		return
	}
	ct := rec.MimeType
	if ct == "" {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Length", fmt.Sprintf("%d", len(data)))
	w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s"`, url.PathEscape(rec.Name)))
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
