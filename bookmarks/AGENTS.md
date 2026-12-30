# 团队书签（Bookmarks）— 插件开发记忆

团队常用入口与书签导航中心，appid `bookmarks`，Go 1.25 纯 Go 单二进制（`modernc.org/sqlite` WAL）+ React 19 / Vite / Tailwind v4 前端，遵循应用协议 v2（主程序 `>= 1.11.0`，`@dootask/tools` 3.x）。

## 本地参考：先读本地，别联网

| 代表词 | 用途 | 本机本地路径 |
| --- | --- | --- |
| `ref:dootask` | 主程序源码（`tokens.css`、`base.css`、`host.ts`） | `/home/coder/workspaces/dootask` |
| `ref:tools` | `@dootask/tools` 3.x 前端库 + Go SDK | `/home/coder/workspaces/dootask-tools` |
| `ref:asset-hub` | Go 1.25 + `modernc.org/sqlite` 单二进制标杆 | `/home/coder/workspaces/dootask-plugins/asset-hub` |
| `ref:academy` | 协议 v2 配置、`use-animated-presence`、`back-intercept` | `/home/coder/workspaces/dootask-plugins/academy` |
| `ref:inspect` | `host-layout.ts` 动态胶囊测量与浮层边界分离 | `/home/coder/workspaces/dootask-plugins/inspect` |
| `ref:expenses` | `AppSelect` 统一选择器标杆 | `/home/coder/workspaces/dootask-plugins/expenses` |
| `ref:crm` | 旗舰无边框样式与抽屉几何标杆 | `/home/coder/workspaces/dootask-plugins/crm` |

## 架构与红线

- **路径前缀四处一致**：`/apps/bookmarks/`（`src/frontend/vite.config.ts`、`0.1.0/nginx.conf`、`0.1.0/config.yml` `menu_items.url` 及 `search.endpoint: apps/bookmarks/api/unified-search`）。
- **端口**：容器监听 `3000`，不对外暴露端口；`nginx.conf` 使用 `proxy_pass http://bookmarks:3000/;` 剥除 `/apps/bookmarks/` 前缀。
- **鉴权**：仅认 `Authorization: Bearer <dta_>`，通过 `github.com/dootask/tools/server/go` 调用 `users/info` 反查身份并 60s 缓存，归一化头像，严禁信任 `x-user-id`。
- **SSRF 防护**：`internal/netguard` 强制限制 HTTP/HTTPS、最多 5 跳重定向且逐跳校验解析 IP，并通过自定义 `DialContext` 在连接层二次防 DNS Rebinding；所有元信息抓取与死链巡检均共用此安全客户端。
- **静态资源预压缩**：Dockerfile 构建 `dist/` 后用 Node `zlib` 生成 `.br` 与 `.gz`；Go `internal/static` 按 `Accept-Encoding` 优先返回 `.br` → `.gz` → 原文件，响应头始终带 `Vary: Accept-Encoding`。
- **OEM 白标中性文案**：所有面向终端用户的文案、报错、README、CHANGELOG、openapi 与 ai-kb 均不硬编码宿主品牌词。

## 常用命令

```bash
# Go 单测（含 SSRF 拦截与元数据解析）
cd src/backend && go test -v ./...

# 前端类型检查与构建
cd src/frontend && pnpm typecheck && pnpm build

# 本地构建镜像（tag 须与版本号一致）
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh . 0.1.0

# 加锁串行上传、安装与刷新 Nginx
flock /tmp/dootask-local-deploy.lock bash -c '
  /home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh . 0.1.0 kuaifan &&
  doo app install community_kuaifan_bookmarks &&
  sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload
'
```
