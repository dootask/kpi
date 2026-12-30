package handlers

import (
	"fmt"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

// StaticConfig 控制前端静态资源托管行为
type StaticConfig struct {
	Dir         string   // 前端构建产物目录，如 ./dist
	BasePath    string   // 应用访问前缀，如 /apps/kpi
	APIPrefixes []string // API 路由前缀，命中这些前缀的未匹配路由固定返回 404 JSON，不回退到 SPA
}

const (
	cacheControlHTML      = "no-cache"
	cacheControlImmutable = "public, max-age=31536000, immutable"
	cacheControlStatic    = "public, max-age=3600"
	cacheControlNoStore   = "no-store"
)

// StaticHandler 返回用于 Gin NoRoute 的静态资源与 SPA 托管处理器
func StaticHandler(cfg StaticConfig) gin.HandlerFunc {
	basePath := normalizeURLPrefix(cfg.BasePath)
	apiPrefixes := make([]string, 0, len(cfg.APIPrefixes))
	for _, p := range cfg.APIPrefixes {
		if norm := normalizeURLPrefix(p); norm != "" {
			apiPrefixes = append(apiPrefixes, norm)
		}
	}
	absDir, _ := filepath.Abs(cfg.Dir)

	return func(c *gin.Context) {
		rawPath := c.Request.URL.Path
		if strings.ContainsRune(rawPath, 0) || hasDotDotSegment(rawPath) {
			writeNoStoreNotFound(c)
			return
		}

		cleanPath := path.Clean("/" + rawPath)

		// API 路径永不回退到 index.html
		for _, prefix := range apiPrefixes {
			if cleanPath == prefix || strings.HasPrefix(cleanPath, prefix+"/") {
				c.Header("Cache-Control", cacheControlNoStore)
				c.JSON(http.StatusNotFound, gin.H{"error": "Not Found"})
				return
			}
		}

		// 静态托管仅允许 GET / HEAD
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			c.Header("Cache-Control", cacheControlNoStore)
			c.Header("Allow", "GET, HEAD")
			c.Status(http.StatusMethodNotAllowed)
			return
		}

		if absDir == "" {
			writeNoStoreNotFound(c)
			return
		}

		// 剥离 /apps/kpi 前缀，同时兼容根路径直接访问
		subPath := cleanPath
		if basePath != "" {
			if cleanPath == basePath {
				subPath = "/"
			} else if strings.HasPrefix(cleanPath, basePath+"/") {
				subPath = strings.TrimPrefix(cleanPath, basePath)
			}
		}

		rel := strings.TrimPrefix(path.Clean("/"+subPath), "/")

		// 不直接暴露预压缩副文件本身
		if strings.HasSuffix(rel, ".br") || strings.HasSuffix(rel, ".gz") {
			writeNoStoreNotFound(c)
			return
		}

		// 根路径直接返回 index.html
		if rel == "" {
			serveStaticFile(c, absDir, "index.html", cacheControlHTML)
			return
		}

		// 尝试精确匹配静态文件
		if fullPath, ok := safeJoinFile(absDir, rel); ok {
			cc := cacheControlFor(rel)
			serveResolvedFile(c, fullPath, rel, cc)
			return
		}

		// 缺失静态资源（/assets/* 或带扩展名路径）返回 404 + no-store
		if isStaticAssetPath(rel) {
			writeNoStoreNotFound(c)
			return
		}

		// 其余前端路由走 SPA 回退到 index.html
		serveStaticFile(c, absDir, "index.html", cacheControlHTML)
	}
}

func hasDotDotSegment(rawPath string) bool {
	for _, seg := range strings.Split(strings.ReplaceAll(rawPath, "\\", "/"), "/") {
		if seg == ".." {
			return true
		}
	}
	return false
}

func normalizeURLPrefix(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "/" {
		return ""
	}
	return "/" + strings.Trim(trimmed, "/")
}

func isStaticAssetPath(rel string) bool {
	if rel == "assets" || strings.HasPrefix(rel, "assets/") {
		return true
	}
	return path.Ext(rel) != ""
}

func cacheControlFor(rel string) string {
	lower := strings.ToLower(rel)
	if lower == "index.html" || strings.HasSuffix(lower, ".html") {
		return cacheControlHTML
	}
	if strings.HasPrefix(rel, "assets/") {
		return cacheControlImmutable
	}
	return cacheControlStatic
}

func writeNoStoreNotFound(c *gin.Context) {
	c.Header("Cache-Control", cacheControlNoStore)
	c.String(http.StatusNotFound, "404 page not found")
}

// safeJoinFile 确保目标路径严格落在 baseDir 内部且为普通文件
func safeJoinFile(baseDir, rel string) (string, bool) {
	if rel == "" || strings.Contains(rel, "..") {
		return "", false
	}
	fullPath := filepath.Clean(filepath.Join(baseDir, filepath.FromSlash(rel)))
	relCheck, err := filepath.Rel(baseDir, fullPath)
	if err != nil || relCheck == "." || strings.HasPrefix(relCheck, "..") {
		return "", false
	}
	info, err := os.Stat(fullPath)
	if err != nil || info.IsDir() {
		return "", false
	}
	return fullPath, true
}

func serveStaticFile(c *gin.Context, baseDir, rel, cacheControl string) {
	fullPath, ok := safeJoinFile(baseDir, rel)
	if !ok {
		writeNoStoreNotFound(c)
		return
	}
	serveResolvedFile(c, fullPath, rel, cacheControl)
}

func serveResolvedFile(c *gin.Context, fullPath, rel, cacheControl string) {
	chosenPath := fullPath
	encoding := ""

	acceptBr, acceptGz := parseAcceptEncoding(c.GetHeader("Accept-Encoding"))
	if acceptBr && regularFileExists(fullPath+".br") {
		chosenPath = fullPath + ".br"
		encoding = "br"
	} else if acceptGz && regularFileExists(fullPath+".gz") {
		chosenPath = fullPath + ".gz"
		encoding = "gzip"
	}

	f, err := os.Open(chosenPath)
	if err != nil {
		writeNoStoreNotFound(c)
		return
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil || info.IsDir() {
		writeNoStoreNotFound(c)
		return
	}

	headers := c.Writer.Header()
	headers.Add("Vary", "Accept-Encoding")
	headers.Set("Cache-Control", cacheControl)
	if ct := detectContentType(rel); ct != "" {
		headers.Set("Content-Type", ct)
	}
	if encoding != "" {
		headers.Set("Content-Encoding", encoding)
		headers.Set("ETag", fmt.Sprintf(`"%x-%x-%s"`, info.ModTime().UnixNano(), info.Size(), encoding))
	} else {
		headers.Set("ETag", fmt.Sprintf(`"%x-%x"`, info.ModTime().UnixNano(), info.Size()))
	}

	http.ServeContent(c.Writer, c.Request, path.Base(rel), info.ModTime(), f)
}

func regularFileExists(p string) bool {
	info, err := os.Stat(p)
	return err == nil && !info.IsDir()
}

// parseAcceptEncoding 解析 Accept-Encoding，遵循 q=0 拒绝语义
func parseAcceptEncoding(header string) (acceptBr, acceptGz bool) {
	if header == "" {
		return false, false
	}
	for _, part := range strings.Split(header, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		segments := strings.Split(part, ";")
		enc := strings.ToLower(strings.TrimSpace(segments[0]))
		q := 1.0
		for _, param := range segments[1:] {
			kv := strings.SplitN(strings.TrimSpace(param), "=", 2)
			if len(kv) == 2 && strings.EqualFold(strings.TrimSpace(kv[0]), "q") {
				if parsed, err := strconv.ParseFloat(strings.TrimSpace(kv[1]), 64); err == nil {
					q = parsed
				}
			}
		}
		if q <= 0 {
			continue
		}
		switch enc {
		case "br":
			acceptBr = true
		case "gzip":
			acceptGz = true
		}
	}
	return acceptBr, acceptGz
}

// detectContentType 为精简 Alpine 镜像补充可靠的扩展名 MIME 映射
func detectContentType(rel string) string {
	ext := strings.ToLower(path.Ext(rel))
	switch ext {
	case ".html", ".htm":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".ico":
		return "image/x-icon"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".woff2":
		return "font/woff2"
	case ".woff":
		return "font/woff"
	case ".ttf":
		return "font/ttf"
	case ".txt":
		return "text/plain; charset=utf-8"
	case ".xml":
		return "application/xml; charset=utf-8"
	case ".wasm":
		return "application/wasm"
	}
	return mime.TypeByExtension(ext)
}
