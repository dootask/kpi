package static

import (
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
)

const BasePath = "/apps/asset-hub"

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

func hasPathTraversal(rawPath string) bool {
	if strings.ContainsRune(rawPath, 0) {
		return true
	}
	if strings.Contains(rawPath, "\\") {
		return true
	}
	// Check both raw and decoded path segments for ".."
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

func acceptsEncoding(r *http.Request, enc string) bool {
	header := r.Header.Get("Accept-Encoding")
	if header == "" {
		return false
	}
	for _, part := range strings.Split(header, ",") {
		p := strings.TrimSpace(part)
		if p == "" {
			continue
		}
		name := p
		qVal := "1"
		if idx := strings.Index(p, ";"); idx >= 0 {
			name = strings.TrimSpace(p[:idx])
			params := strings.TrimSpace(p[idx+1:])
			for _, kv := range strings.Split(params, ";") {
				kv = strings.TrimSpace(kv)
				if strings.HasPrefix(kv, "q=") {
					qVal = strings.TrimSpace(strings.TrimPrefix(kv, "q="))
				}
			}
		}
		if strings.EqualFold(name, enc) && qVal != "0" && qVal != "0.0" && qVal != "0.00" && qVal != "0.000" {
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
	if acceptsEncoding(r, "br") {
		if st, err := os.Stat(fullPath + ".br"); err == nil && !st.IsDir() {
			targetPath = fullPath + ".br"
			encoding = "br"
		}
	}
	if encoding == "" && acceptsEncoding(r, "gzip") {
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

func writeNotFound(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusNotFound)
	_, _ = w.Write([]byte("Not Found"))
}

func writeBadRequest(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusBadRequest)
	_, _ = w.Write([]byte("Bad Request"))
}

func looksLikeAssetOrFile(relPath string) bool {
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
	if hasPathTraversal(rawPath) {
		writeBadRequest(w)
		return
	}

	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	reqPath := r.URL.Path
	relPath := reqPath
	hasBase := false
	if reqPath == BasePath {
		relPath = "/"
		hasBase = true
	} else if strings.HasPrefix(reqPath, BasePath+"/") {
		relPath = strings.TrimPrefix(reqPath, BasePath)
		hasBase = true
	}

	// Static hashed assets (/assets/* or /apps/asset-hub/assets/*)
	if strings.HasPrefix(relPath, "/assets/") {
		full, ok := h.resolveSafePath(relPath)
		if !ok {
			writeBadRequest(w)
			return
		}
		if !h.serveFile(w, r, full, "public, max-age=31536000, immutable") {
			writeNotFound(w)
		}
		return
	}

	// Explicit static file with extension (e.g. /favicon.ico, /foo.png, /missing.js)
	if looksLikeAssetOrFile(relPath) {
		full, ok := h.resolveSafePath(relPath)
		if !ok {
			writeBadRequest(w)
			return
		}
		cc := "public, max-age=3600"
		if strings.HasSuffix(strings.ToLower(full), ".html") {
			cc = "no-cache"
		}
		if !h.serveFile(w, r, full, cc) {
			writeNotFound(w)
		}
		return
	}

	// Root or base path without locale -> redirect to /apps/asset-hub/{locale}
	segments := strings.Split(strings.Trim(relPath, "/"), "/")
	if relPath == "/" || len(segments) == 0 || segments[0] == "" {
		q := r.URL.Query()
		lang := model.NormalizeLocale(q.Get("lang"))
		q.Del("lang")
		target := BasePath + "/" + lang
		if encoded := q.Encode(); encoded != "" {
			target += "?" + encoded
		}
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, r, target, http.StatusTemporaryRedirect)
		return
	}

	// Normalize locale segment (e.g. /apps/asset-hub/zh-CN -> /apps/asset-hub/zh)
	localeSeg := segments[0]
	normalized := model.NormalizeLocale(localeSeg)
	if !hasBase || normalized != localeSeg {
		rest := ""
		if len(segments) > 1 {
			rest = "/" + strings.Join(segments[1:], "/")
		}
		target := BasePath + "/" + normalized + rest
		if r.URL.RawQuery != "" {
			target += "?" + r.URL.RawQuery
		}
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, r, target, http.StatusTemporaryRedirect)
		return
	}

	// Deep link from message cards or federated search: ?asset=<id>, ?approval=<id>, ?consumable=<id>
	if len(segments) == 1 {
		q := r.URL.Query()
		if assetID := strings.TrimSpace(q.Get("asset")); assetID != "" {
			q.Del("asset")
			q.Del("asset_id")
			target := BasePath + "/" + normalized + "/assets/" + url.PathEscape(assetID)
			if encoded := q.Encode(); encoded != "" {
				target += "?" + encoded
			}
			w.Header().Set("Cache-Control", "no-store")
			http.Redirect(w, r, target, http.StatusTemporaryRedirect)
			return
		}
		if assetID := strings.TrimSpace(q.Get("asset_id")); assetID != "" {
			q.Del("asset_id")
			target := BasePath + "/" + normalized + "/assets/" + url.PathEscape(assetID)
			if encoded := q.Encode(); encoded != "" {
				target += "?" + encoded
			}
			w.Header().Set("Cache-Control", "no-store")
			http.Redirect(w, r, target, http.StatusTemporaryRedirect)
			return
		}
		if approvalID := strings.TrimSpace(q.Get("approval")); approvalID != "" {
			q.Del("approval")
			q.Del("approval_id")
			target := BasePath + "/" + normalized + "/approvals/" + url.PathEscape(approvalID)
			if encoded := q.Encode(); encoded != "" {
				target += "?" + encoded
			}
			w.Header().Set("Cache-Control", "no-store")
			http.Redirect(w, r, target, http.StatusTemporaryRedirect)
			return
		}
		if approvalID := strings.TrimSpace(q.Get("approval_id")); approvalID != "" {
			q.Del("approval_id")
			target := BasePath + "/" + normalized + "/approvals/" + url.PathEscape(approvalID)
			if encoded := q.Encode(); encoded != "" {
				target += "?" + encoded
			}
			w.Header().Set("Cache-Control", "no-store")
			http.Redirect(w, r, target, http.StatusTemporaryRedirect)
			return
		}
		if consumableID := strings.TrimSpace(q.Get("consumable")); consumableID != "" {
			q.Del("consumable")
			q.Del("consumable_id")
			target := BasePath + "/" + normalized + "/consumables/" + url.PathEscape(consumableID)
			if encoded := q.Encode(); encoded != "" {
				target += "?" + encoded
			}
			w.Header().Set("Cache-Control", "no-store")
			http.Redirect(w, r, target, http.StatusTemporaryRedirect)
			return
		}
		if consumableID := strings.TrimSpace(q.Get("consumable_id")); consumableID != "" {
			q.Del("consumable_id")
			target := BasePath + "/" + normalized + "/consumables/" + url.PathEscape(consumableID)
			if encoded := q.Encode(); encoded != "" {
				target += "?" + encoded
			}
			w.Header().Set("Cache-Control", "no-store")
			http.Redirect(w, r, target, http.StatusTemporaryRedirect)
			return
		}
	}

	// SPA fallback -> index.html with Cache-Control: no-cache
	indexFull, ok := h.resolveSafePath("/index.html")
	if !ok || !h.serveFile(w, r, indexFull, "no-cache") {
		writeNotFound(w)
	}
}
