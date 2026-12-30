package httpapi

import (
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/dootask/pdf-tools/internal/auth"
	"github.com/dootask/pdf-tools/internal/pdfops"
	"github.com/dootask/pdf-tools/internal/repo"
)

func (s *Server) readSingleUploadedPDF(w http.ResponseWriter, r *http.Request, fieldName string) ([]byte, string, error) {
	maxBytes := s.cfg.MaxUploadBytes()
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes+2*1024*1024)
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		return nil, "", fmt.Errorf("upload exceeds %d MB limit or invalid multipart form", s.cfg.MaxUploadMB)
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}

	file, header, err := r.FormFile(fieldName)
	if err != nil {
		return nil, "", errors.New("missing PDF file")
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
	if err != nil {
		return nil, "", errors.New("failed to read uploaded file")
	}
	if int64(len(data)) > maxBytes {
		return nil, "", fmt.Errorf("file size exceeds %d MB limit", s.cfg.MaxUploadMB)
	}
	if !pdfops.IsPDFBytes(data) {
		return nil, "", pdfops.ErrInvalidPDF
	}
	return data, sanitizeFileName(header.Filename), nil
}

func (s *Server) readMultiUploadedPDFs(w http.ResponseWriter, r *http.Request, fieldName string) ([][]byte, []string, error) {
	maxPerFile := s.cfg.MaxUploadBytes()
	maxTotal := maxPerFile * 4
	if maxTotal > 200*1024*1024 {
		maxTotal = 200 * 1024 * 1024
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxTotal+4*1024*1024)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		return nil, nil, fmt.Errorf("upload exceeds limit or invalid multipart form")
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}

	headers := r.MultipartForm.File[fieldName]
	if len(headers) < 2 {
		return nil, nil, pdfops.ErrTooFewFiles
	}
	if len(headers) > 30 {
		return nil, nil, errors.New("maximum 30 files per merge request")
	}

	filesData := make([][]byte, 0, len(headers))
	names := make([]string, 0, len(headers))
	var totalBytes int64
	for _, fh := range headers {
		b, err := readMultipartHeader(fh, maxPerFile)
		if err != nil {
			return nil, nil, err
		}
		totalBytes += int64(len(b))
		if totalBytes > maxTotal {
			return nil, nil, fmt.Errorf("combined file size exceeds %d MB limit", maxTotal/(1024*1024))
		}
		if !pdfops.IsPDFBytes(b) {
			return nil, nil, fmt.Errorf("%s: %w", sanitizeFileName(fh.Filename), pdfops.ErrInvalidPDF)
		}
		filesData = append(filesData, b)
		names = append(names, sanitizeFileName(fh.Filename))
	}
	return filesData, names, nil
}

func readMultipartHeader(fh *multipart.FileHeader, maxBytes int64) ([]byte, error) {
	f, err := fh.Open()
	if err != nil {
		return nil, errors.New("failed to open uploaded file")
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
	if err != nil {
		return nil, errors.New("failed to read uploaded file")
	}
	if int64(len(data)) > maxBytes {
		return nil, fmt.Errorf("%s exceeds %d MB limit", sanitizeFileName(fh.Filename), maxBytes/(1024*1024))
	}
	return data, nil
}

func sanitizeFileName(name string) string {
	base := filepath.Base(strings.TrimSpace(name))
	if base == "" || base == "." || base == "/" {
		return "document.pdf"
	}
	return base
}

func outputFileName(orig, suffix string) string {
	ext := filepath.Ext(orig)
	base := strings.TrimSuffix(orig, ext)
	if base == "" {
		base = "document"
	}
	return base + "_" + suffix + ".pdf"
}

func parseBoolForm(v string, defaultVal bool) bool {
	v = strings.TrimSpace(strings.ToLower(v))
	if v == "" {
		return defaultVal
	}
	return v == "true" || v == "1" || v == "yes" || v == "on"
}

func writePDFResponse(w http.ResponseWriter, fileName string, res *pdfops.ProcessResult) {
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="output.pdf"; filename*=UTF-8''%s`, url.PathEscape(fileName)))
	w.Header().Set("X-Original-Size", strconv.FormatInt(res.OriginalSize, 10))
	w.Header().Set("X-Optimized-Size", strconv.FormatInt(res.OutputSize, 10))
	w.Header().Set("X-Output-Size", strconv.FormatInt(res.OutputSize, 10))
	w.Header().Set("X-Saved-Bytes", strconv.FormatInt(res.SavedBytes, 10))
	w.Header().Set("X-Saved-Percent", fmt.Sprintf("%.1f", res.SavedPercent))
	w.Header().Set("X-Page-Count", strconv.Itoa(res.PageCount))
	w.Header().Set("X-Duration-Ms", strconv.FormatInt(res.DurationMs, 10))
	w.Header().Set("Access-Control-Expose-Headers", "Content-Disposition, X-Original-Size, X-Optimized-Size, X-Output-Size, X-Saved-Bytes, X-Saved-Percent, X-Page-Count, X-Duration-Ms")
	w.Header().Set("Content-Length", strconv.Itoa(len(res.Data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(res.Data)
}

func (s *Server) handlePDFEncrypt(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	data, fileName, err := s.readSingleUploadedPDF(w, r, "file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_file", err.Error())
		return
	}

	opts := pdfops.EncryptOptions{
		UserPassword:  r.FormValue("userPassword"),
		OwnerPassword: r.FormValue("ownerPassword"),
		AllowPrint:    parseBoolForm(r.FormValue("allowPrint"), true),
		AllowCopy:     parseBoolForm(r.FormValue("allowCopy"), false),
		AllowModify:   parseBoolForm(r.FormValue("allowModify"), false),
		AllowAnnotate: parseBoolForm(r.FormValue("allowAnnotate"), false),
	}

	res, err := pdfops.Encrypt(data, opts)
	if err != nil {
		_, _ = s.store.AddHistory(repo.OperationRecord{
			UserID:        user.UserID,
			Operation:     "encrypt",
			ExecutionMode: "server",
			FileName:      fileName,
			FileSize:      int64(len(data)),
			Status:        "failed",
			Summary:       "AES-256",
		})
		writeError(w, http.StatusBadRequest, "encrypt_failed", err.Error())
		return
	}

	_, _ = s.store.AddHistory(repo.OperationRecord{
		UserID:        user.UserID,
		Operation:     "encrypt",
		ExecutionMode: "server",
		FileName:      fileName,
		FileSize:      res.OriginalSize,
		OutputSize:    res.OutputSize,
		PageCount:     res.PageCount,
		DurationMs:    res.DurationMs,
		Status:        "success",
		Summary:       "AES-256",
	})
	writePDFResponse(w, outputFileName(fileName, "encrypted"), res)
}

func (s *Server) handlePDFDecrypt(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	data, fileName, err := s.readSingleUploadedPDF(w, r, "file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_file", err.Error())
		return
	}
	password := r.FormValue("password")

	res, err := pdfops.Decrypt(data, password)
	if err != nil {
		_, _ = s.store.AddHistory(repo.OperationRecord{
			UserID:        user.UserID,
			Operation:     "decrypt",
			ExecutionMode: "server",
			FileName:      fileName,
			FileSize:      int64(len(data)),
			Status:        "failed",
			Summary:       "invalid password or unsupported encryption",
		})
		writeError(w, http.StatusBadRequest, "decrypt_failed", err.Error())
		return
	}

	_, _ = s.store.AddHistory(repo.OperationRecord{
		UserID:        user.UserID,
		Operation:     "decrypt",
		ExecutionMode: "server",
		FileName:      fileName,
		FileSize:      res.OriginalSize,
		OutputSize:    res.OutputSize,
		PageCount:     res.PageCount,
		DurationMs:    res.DurationMs,
		Status:        "success",
		Summary:       "unlocked",
	})
	writePDFResponse(w, outputFileName(fileName, "decrypted"), res)
}

func (s *Server) handlePDFOptimize(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	data, fileName, err := s.readSingleUploadedPDF(w, r, "file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_file", err.Error())
		return
	}

	res, err := pdfops.Optimize(data)
	if err != nil {
		_, _ = s.store.AddHistory(repo.OperationRecord{
			UserID:        user.UserID,
			Operation:     "optimize",
			ExecutionMode: "server",
			FileName:      fileName,
			FileSize:      int64(len(data)),
			Status:        "failed",
		})
		writeError(w, http.StatusBadRequest, "optimize_failed", err.Error())
		return
	}

	summary := fmt.Sprintf("%.1f%%", -res.SavedPercent)
	if res.SavedBytes >= 0 {
		summary = fmt.Sprintf("-%.1f%%", res.SavedPercent)
	}
	_, _ = s.store.AddHistory(repo.OperationRecord{
		UserID:        user.UserID,
		Operation:     "optimize",
		ExecutionMode: "server",
		FileName:      fileName,
		FileSize:      res.OriginalSize,
		OutputSize:    res.OutputSize,
		PageCount:     res.PageCount,
		DurationMs:    res.DurationMs,
		Status:        "success",
		Summary:       summary,
	})
	writePDFResponse(w, outputFileName(fileName, "optimized"), res)
}

func (s *Server) handlePDFInspect(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	data, fileName, err := s.readSingleUploadedPDF(w, r, "file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_file", err.Error())
		return
	}
	password := r.FormValue("password")

	res, err := pdfops.Inspect(data, fileName, password)
	if err != nil {
		writeError(w, http.StatusBadRequest, "inspect_failed", err.Error())
		return
	}

	summary := "PDF " + res.Version
	if res.Encrypted {
		summary += " · Encrypted"
	}
	_, _ = s.store.AddHistory(repo.OperationRecord{
		UserID:        user.UserID,
		Operation:     "inspect",
		ExecutionMode: "server",
		FileName:      fileName,
		FileSize:      res.FileSize,
		PageCount:     res.PageCount,
		DurationMs:    res.DurationMs,
		Status:        "success",
		Summary:       strings.TrimSpace(summary),
	})
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handlePDFMerge(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	files, names, err := s.readMultiUploadedPDFs(w, r, "files")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_files", err.Error())
		return
	}

	res, err := pdfops.Merge(files)
	if err != nil {
		writeError(w, http.StatusBadRequest, "merge_failed", err.Error())
		return
	}

	displayName := fmt.Sprintf("%s (+%d)", names[0], len(names)-1)
	_, _ = s.store.AddHistory(repo.OperationRecord{
		UserID:        user.UserID,
		Operation:     "merge",
		ExecutionMode: "server",
		FileName:      displayName,
		FileSize:      res.OriginalSize,
		OutputSize:    res.OutputSize,
		PageCount:     res.PageCount,
		DurationMs:    res.DurationMs,
		Status:        "success",
		Summary:       fmt.Sprintf("%d files", len(files)),
	})
	writePDFResponse(w, "merged.pdf", res)
}

func (s *Server) handlePDFSplit(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	data, fileName, err := s.readSingleUploadedPDF(w, r, "file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_file", err.Error())
		return
	}
	pages := strings.TrimSpace(r.FormValue("pages"))

	res, err := pdfops.SplitExtract(data, pages)
	if err != nil {
		writeError(w, http.StatusBadRequest, "split_failed", err.Error())
		return
	}

	_, _ = s.store.AddHistory(repo.OperationRecord{
		UserID:        user.UserID,
		Operation:     "split",
		ExecutionMode: "server",
		FileName:      fileName,
		FileSize:      res.OriginalSize,
		OutputSize:    res.OutputSize,
		PageCount:     res.PageCount,
		DurationMs:    res.DurationMs,
		Status:        "success",
		Summary:       pages,
	})
	writePDFResponse(w, outputFileName(fileName, "extracted"), res)
}
