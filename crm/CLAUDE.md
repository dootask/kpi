# CRM 插件 — 给 AI 的项目说明

DooTask 微前端 CRM 插件（appid `crm`），跑在主程序 iframe 里。技术栈：MoonBit 1.0 Native 单二进制后端（`src/backend/` + SQLite WAL + zlib C FFI）+ React 19 + Vite 8 SPA 前端（`src/frontend/`，Tailwind v4 + shadcn/ui `radix-ui` + TipTap + TanStack Router）。

## 跟主程序 / DooTask 打交道：先读本地，别联网
主程序、工具库、文档都在本机，查 DooTask API / 约定 / 主程序行为时**读本地源码，不要上网搜 DooTask**：
- 主程序源码：`/home/coder/workspaces/dootask`
- `@dootask/tools` 源码：`/home/coder/workspaces/dootask-tools`
- 共享 MoonBit 底座：`/home/coder/workspaces/dootask-plugins/_moonbit-kit`

## 目录结构
- `src/backend/`：MoonBit 1.0 Native 后端（`cmd/server/main.mbt`、`router.mbt`、`db.mbt`、`dootask.mbt`、`sanitize.mbt`、`uploads.mbt`、`zip.mbt`、`backup.mbt`、`changelog.mbt`、`reminder.mbt`、`native_helpers.c`、`backend_wbtest.mbt`）
- `src/frontend/`：纯 Vite SPA 前端（`src/routes/`、`src/components/`、`src/lib/`，`#/` = `src/`）
- `src/packages/`：共享 MoonBit 包（`plugin-kit`、`dootask-tools`）
- `src/Dockerfile`：多阶段双架构镜像（Vite SPA + `.br`/`.gz` 预压缩 -> MoonBit Native 编译 -> `gcr.io/distroless/cc-debian12`）
- 版本目录 `0.3.0/`：`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`ai-kb/`、`CHANGELOG*.md`

## 常用命令
- 前端检查与构建（在 `src/frontend/`）：`npx tsc --noEmit && pnpm build`
- 后端单测与构建（在 `src/backend/`）：`moon test --target native && moon build --target native --release cmd/server`
- 本地 Docker 构建：`docker build -t dootask/crm:0.3.0 -f src/Dockerfile src`

## 列表页保活架构
`/`、`/customers`、`/opportunities` 的路由文件仅占位（`component: () => null`）。真正内容在 `src/frontend/src/components/views/{dashboard,customers-list,opportunities-list}.tsx`，由 `keep-alive.tsx` 常驻挂载保活；详情页 `$id` 与管理页走 `__root.tsx` 的 `<Outlet />`。

## 存量兼容红线
- 数据库路径：`${CRM_DATA_DIR:-${DATA_DIR:-/app/data}}/crm.db`，表结构、索引与种子数据 100% 兼容旧版。
- 上传目录：`${CRM_UPLOAD_DIR:-<DATA_DIR>/uploads}`；存储名为无扩展名 UUID，经 `upload_guard` 严格白名单与魔数校验。
- 备份目录：`<DATA_DIR>/backups/`，兼容 `.zip`（`manifest.json` + `crm.db` + `uploads/*`）与旧版单 `.db` 还原。
- 鉴权：`Authorization: Bearer <token>` 经主程序 `/api/users/info` 反查（60 秒缓存）；配置 `CRM_ADMIN_USER_IDS` 时仅名单内为管理员，留空回退 DooTask 系统管理员（`identity` 含 `admin`）。
- 定时提醒：后端内置 `run_daily_reminder_scheduler`，每天容器本地时区 `09:00` 触发一次跟进到期提醒。
- 静态托管：支持 `/apps/crm/` 与根路径；HTML/SPA 回退 `Cache-Control: no-cache`，`/assets/*` 设 `public, max-age=31536000, immutable`，缺失静态资源返回 `404` + `Cache-Control: no-store`。
