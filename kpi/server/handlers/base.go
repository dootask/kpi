package handlers

import (
	"os"
	"strings"

	"github.com/gin-gonic/gin"
)

// resolveBasePath 解析同源相对路径前缀（如 /apps/kpi），不拼协议和主机名，
// 避免在 HTTP 宿主或反代 X-Forwarded-Proto=https 场景下生成写死 https:// 的下载链接。
func resolveBasePath(c *gin.Context) string {
	// 1. DooTask nginx 反代传入 X-Forwarded-Host: <host>/apps/kpi
	if xfHost := strings.TrimSpace(c.GetHeader("X-Forwarded-Host")); xfHost != "" {
		if idx := strings.IndexByte(xfHost, ','); idx >= 0 {
			xfHost = strings.TrimSpace(xfHost[:idx])
		}
		if slash := strings.IndexByte(xfHost, '/'); slash >= 0 {
			if prefix := normalizeURLPrefix(xfHost[slash:]); prefix != "" {
				return prefix
			}
		}
	}

	// 2. 标准反代前缀头
	if xfPrefix := normalizeURLPrefix(c.GetHeader("X-Forwarded-Prefix")); xfPrefix != "" {
		return xfPrefix
	}

	// 3. 环境变量 BASE_PATH（容器默认 /apps/kpi；显式设为 "/" 时返回空前缀）
	if raw, ok := os.LookupEnv("BASE_PATH"); ok {
		return normalizeURLPrefix(raw)
	}

	// 4. 默认与前端 /apps/kpi 前缀保持一致
	return "/apps/kpi"
}

// BaseMiddleware 基础中间件：设置同源路径前缀
func BaseMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Set("base_url", resolveBasePath(c))
		c.Next()
	}
}
