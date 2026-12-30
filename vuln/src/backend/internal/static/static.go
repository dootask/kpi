package static

import (
	"bytes"
	"embed"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const BasePath = "/apps/vuln"

//go:embed all:webdist
var embeddedFS embed.FS

type Handler struct {
	root string
	sub  fs.FS
}

func NewHandler(staticDir string) *Handler {
	abs, err := filepath.Abs(staticDir)
	if err != nil {
		abs = staticDir
	}
	sub, _ := fs.Sub(embeddedFS, "webdist")
	return &Handler{root: abs, sub: sub}
}

func HasPathTraversal(rawPath string) bool {
	if strings.ContainsRune(rawPath, 0) || strings.Contains(rawPath, "\\") {
		return true
	}
	decoded, err := url.PathUnescape(rawPath)
	if err != nil {
		return true
	}
	for _, candidate := range []string{rawPath, decoded} {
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
	case ".wasm":
		return "application/wasm"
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

func (h *Handler) serveDiskFile(w http.ResponseWriter, r *http.Request, fullPath string, cacheControl string) bool {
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

func (h *Handler) serveEmbedFile(w http.ResponseWriter, r *http.Request, relPath string, cacheControl string) bool {
	if h.sub == nil {
		return false
	}
	clean := strings.TrimPrefix(path.Clean("/"+relPath), "/")
	if clean == "" || clean == "." {
		clean = "index.html"
	}
	if _, err := fs.Stat(h.sub, clean); err != nil {
		return false
	}
	target := clean
	encoding := ""
	ae := r.Header.Get("Accept-Encoding")
	if AcceptsEncoding(ae, "br") {
		if _, err := fs.Stat(h.sub, clean+".br"); err == nil {
			target = clean + ".br"
			encoding = "br"
		}
	}
	if encoding == "" && AcceptsEncoding(ae, "gzip") {
		if _, err := fs.Stat(h.sub, clean+".gz"); err == nil {
			target = clean + ".gz"
			encoding = "gzip"
		}
	}
	data, err := fs.ReadFile(h.sub, target)
	if err != nil {
		return false
	}
	w.Header().Set("Content-Type", contentTypeForPath(clean))
	w.Header().Set("Cache-Control", cacheControl)
	w.Header().Add("Vary", "Accept-Encoding")
	if encoding != "" {
		w.Header().Set("Content-Encoding", encoding)
	}
	http.ServeContent(w, r, path.Base(clean), time.Time{}, bytes.NewReader(data))
	return true
}

func (h *Handler) serveAsset(w http.ResponseWriter, r *http.Request, relPath string, cacheControl string) bool {
	if full, ok := h.resolveSafePath(relPath); ok {
		if h.serveDiskFile(w, r, full, cacheControl) {
			return true
		}
	}
	return h.serveEmbedFile(w, r, relPath, cacheControl)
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
		if !h.serveAsset(w, r, relPath, "public, max-age=31536000, immutable") {
			http.Error(w, "Not Found", http.StatusNotFound)
		}
		return
	}

	if looksLikeFile(relPath) {
		cc := "public, max-age=3600"
		if strings.HasSuffix(strings.ToLower(relPath), ".html") {
			cc = "no-cache"
		}
		if !h.serveAsset(w, r, relPath, cc) {
			http.Error(w, "Not Found", http.StatusNotFound)
		}
		return
	}

	if !h.serveAsset(w, r, "/index.html", "no-cache") {
		http.Error(w, "Frontend assets not built", http.StatusNotFound)
	}
}
