package utils

import (
	"net/url"
	"strings"
)

// GetFileURL 拼接同源相对下载路径（如 /apps/kpi/api/download/...）。
// 仅保留路径前缀，不写死 http:// 或 https:// 协议，由浏览器/前端按当前页面协议解析。
func GetFileURL(baseURL, filePath string) string {
	if strings.HasPrefix(filePath, "http://") || strings.HasPrefix(filePath, "https://") {
		return filePath
	}

	prefix := strings.TrimSpace(baseURL)
	if strings.HasPrefix(prefix, "http://") || strings.HasPrefix(prefix, "https://") {
		if parsed, err := url.Parse(prefix); err == nil {
			prefix = parsed.Path
		}
	}
	prefix = strings.Trim(prefix, "/")
	cleanPath := strings.TrimPrefix(strings.TrimSpace(filePath), "/")

	if prefix == "" {
		return "/" + cleanPath
	}
	return "/" + prefix + "/" + cleanPath
}
