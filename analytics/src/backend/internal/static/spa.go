package static

import (
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
)

const BasePath = "/apps/analytics"

type Handler struct {
	root string
}

func NewHandler(staticDir string) *Handler {
	abs, err := filepath.Abs(staticDir)
	if err != nil {
		abs = staticDir
	}
	return &Handler{root: abs}
}

func HasPathTraversal(raw string) bool {
	if strings.Contains(raw, "\\") || strings.Contains(raw, "\x00") {
		return true
	}
	candidates := []string{raw}
	if decoded, err := url.PathUnescape(raw); err == nil && decoded != raw {
		candidates = append(candidates, decoded)
	}
	for _, candidate := range candidates {
		if strings.Contains(candidate, "\\") || strings.Contains(candidate, "\x00") {
			return true
		}
		for _, seg := range strings.Split(candidate, "/") {
			if seg == ".." {
				return true
			}
		}
	}
	return false
}

func (h *Handler) resolveSafePath(rel string) (string, bool) {
	cleaned := path.Clean("/" + rel)
	if strings.Contains(cleaned, "..") {
		return "", false
	}
	full := filepath.Join(h.root, filepath.FromSlash(strings.TrimPrefix(cleaned, "/")))
	relCheck, err := filepath.Rel(h.root, full)
	if err != nil || strings.HasPrefix(relCheck, "..") {
		return "", false
	}
	return full, true
}

func AcceptsEncoding(header string, enc string) bool {
	if header == "" {
		return false
	}
	for _, part := range strings.Split(header, ",") {
		p := strings.TrimSpace(part)
		if p == "" {
			continue
		}
		name := p
		qVal := 1.0
		if idx := strings.Index(p, ";"); idx >= 0 {
			name = strings.TrimSpace(p[:idx])
			params := strings.TrimSpace(p[idx+1:])
			for _, kv := range strings.Split(params, ";") {
				kv = strings.TrimSpace(kv)
				if strings.HasPrefix(strings.ToLower(kv), "q=") {
					if parsed, err := strconv.ParseFloat(strings.TrimSpace(kv[2:]), 64); err == nil {
						qVal = parsed
					}
				}
			}
		}
		if strings.EqualFold(name, enc) && qVal > 0 {
			return true
		}
	}
	return false
}

func contentTypeForPath(filePath string) string {
	ext := strings.ToLower(filepath.Ext(filePath))
	switch ext {
	case ".html":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "application/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".json":
		return "application/json; charset=utf-8"
	case ".ico":
		return "image/x-icon"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".woff2":
		return "font/woff2"
	case ".woff":
		return "font/woff"
	}
	if ct := mime.TypeByExtension(ext); ct != "" {
		return ct
	}
	return "application/octet-stream"
}

func (h *Handler) serveFile(w http.ResponseWriter, r *http.Request, fullPath string, cacheControl string) bool {
	info, err := os.Stat(fullPath)
	if err != nil || info.IsDir() {
		return false
	}

	targetPath := fullPath
	encoding := ""
	ae := r.Header.Get("Accept-Encoding")
	if AcceptsEncoding(ae, "br") {
		if st, err := os.Stat(fullPath + ".br"); err == nil && !st.IsDir() {
			targetPath = fullPath + ".br"
			encoding = "br"
		}
	}
	if encoding == "" && AcceptsEncoding(ae, "gzip") {
		if st, err := os.Stat(fullPath + ".gz"); err == nil && !st.IsDir() {
			targetPath = fullPath + ".gz"
			encoding = "gzip"
		}
	}

	f, err := os.Open(targetPath)
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || st.IsDir() {
		return false
	}

	w.Header().Set("Content-Type", contentTypeForPath(fullPath))
	w.Header().Set("Cache-Control", cacheControl)
	w.Header().Add("Vary", "Accept-Encoding")
	if encoding != "" {
		w.Header().Set("Content-Encoding", encoding)
	}
	http.ServeContent(w, r, filepath.Base(fullPath), st.ModTime(), f)
	return true
}

func looksLikeFile(relPath string) bool {
	if strings.HasPrefix(relPath, "/assets/") || relPath == "/assets" {
		return true
	}
	base := path.Base(relPath)
	if base == "." || base == "/" {
		return false
	}
	return strings.Contains(base, ".")
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	rawPath := r.URL.RawPath
	if rawPath == "" {
		rawPath = r.URL.Path
	}
	if HasPathTraversal(rawPath) {
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}

	relPath := r.URL.Path
	if relPath == BasePath {
		relPath = "/"
	} else if strings.HasPrefix(relPath, BasePath+"/") {
		relPath = strings.TrimPrefix(relPath, BasePath)
	}

	if strings.HasPrefix(relPath, "/assets/") {
		full, ok := h.resolveSafePath(relPath)
		if !ok {
			http.Error(w, "Bad Request", http.StatusBadRequest)
			return
		}
		if !h.serveFile(w, r, full, "public, max-age=31536000, immutable") {
			http.Error(w, "Not Found", http.StatusNotFound)
		}
		return
	}

	if looksLikeFile(relPath) {
		full, ok := h.resolveSafePath(relPath)
		if !ok {
			http.Error(w, "Bad Request", http.StatusBadRequest)
			return
		}
		cc := "public, max-age=3600"
		if strings.HasSuffix(strings.ToLower(full), ".html") {
			cc = "no-cache"
		}
		if !h.serveFile(w, r, full, cc) {
			http.Error(w, "Not Found", http.StatusNotFound)
		}
		return
	}

	indexFull, ok := h.resolveSafePath("/index.html")
	if !ok || !h.serveFile(w, r, indexFull, "no-cache") {
		http.Error(w, "Frontend assets not built", http.StatusNotFound)
	}
}
