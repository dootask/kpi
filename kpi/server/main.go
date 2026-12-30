package main

import (
	"log"
	"net/http"
	"os"
	"strings"

	"dootask-kpi-server/handlers"
	"dootask-kpi-server/models"
	"dootask-kpi-server/routes"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
)

func envOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func formatListenAddr(port string) string {
	if strings.Contains(port, ":") {
		return port
	}
	return ":" + port
}

func newRouter(staticDir, basePath string) *gin.Engine {
	r := gin.Default()

	// 配置CORS
	config := cors.DefaultConfig()
	config.AllowAllOrigins = true
	config.AllowHeaders = []string{"Origin", "Content-Length", "Content-Type", "Authorization"}
	config.AllowMethods = []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"}
	r.Use(cors.New(config))

	// 基础中间件
	r.Use(handlers.BaseMiddleware())

	// 健康检查
	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "OK",
			"message": "KPI系统后端服务正常运行",
		})
	})

	// API 路由：同时兼容 nginx 剥离前缀后的 /api 以及带 /apps/kpi 前缀直连访问
	routes.SetupRoutes(r.Group("/api"))
	apiPrefixes := []string{"/api"}
	if trimmed := strings.Trim(basePath, "/"); trimmed != "" {
		prefixedAPI := "/" + trimmed + "/api"
		routes.SetupRoutes(r.Group(prefixedAPI))
		apiPrefixes = append(apiPrefixes, prefixedAPI)
	}

	// 前端静态资源托管与 SPA 回退
	r.NoRoute(handlers.StaticHandler(handlers.StaticConfig{
		Dir:         staticDir,
		BasePath:    basePath,
		APIPrefixes: apiPrefixes,
	}))

	return r
}

func main() {
	// 初始化数据库
	models.InitDB()

	// 没有模板、绩效规则时写入示例模板和默认规则
	models.CreateTestData()

	// 设置Gin模式
	gin.SetMode(gin.ReleaseMode)

	staticDir := envOrDefault("STATIC_DIR", "./dist")
	basePath := envOrDefault("BASE_PATH", "/apps/kpi")
	port := envOrDefault("PORT", "8080")
	compatPort := strings.TrimSpace(os.Getenv("COMPAT_PORT"))

	r := newRouter(staticDir, basePath)

	// 启动自动清理任务并同步存量待办角标
	handlers.StartSSECleanupTask()
	handlers.CleanupExportFiles()
	handlers.SyncAllKPIBadgesAsync("")

	// 若配置了兼容端口（如旧版 nginx 仍反代 :3000），同进程复用同一路由，零额外运行时开销
	if compatPort != "" && compatPort != port {
		compatAddr := formatListenAddr(compatPort)
		go func() {
			log.Printf("KPI系统兼容端口监听在 %s", compatAddr)
			if err := http.ListenAndServe(compatAddr, r); err != nil {
				log.Printf("兼容端口 %s 监听失败: %v", compatAddr, err)
			}
		}()
	}

	addr := formatListenAddr(port)
	log.Printf("KPI系统服务器启动在端口 %s（静态目录: %s，前缀: %s）", addr, staticDir, basePath)
	log.Fatal(r.Run(addr))
}
