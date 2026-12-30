# helpdesk — DooTask 工单中心插件

MoonBit 1.0 Native 单二进制后端（`moonbitlang/async` HTTP + `moonbit-community/sqlite3` WAL + `dootask/plugin_kit`）+ React 19 Vite 7 Tailwind v4 SPA 前端，协议 v2，挂载路径 `/apps/helpdesk`，最小运行时镜像 `gcr.io/distroless/cc-debian12`（≤ 35 MB）。

## 常用命令

- **后端单测与构建**（在 `src/backend/` 下执行）：
  - `PATH="$HOME/.moon/bin:$PATH" moon test --target native` — 全量单测与 HTTP 集成测试
  - `PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server` — 构建原生二进制
- **前端类型检查与构建**（在 `src/frontend/` 下执行）：
  - `npx tsc --noEmit` — TypeScript 类型检查
  - `pnpm build` — 构建 Vite SPA 产物至 `src/frontend/dist/`
- **Docker 镜像构建**：
  - `docker build -t dootask/helpdesk:0.4.0 -f src/Dockerfile src`

## 目录结构

- `config.yml`、`logo.svg`、`README*.md` — 顶层商店元数据
- `0.1.0/`、`0.2.0/`、`0.3.0/`、`0.3.1/` — 历史已发布版本目录（**严禁修改**）
- `0.4.0/` — 当前版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`ai-kb/`、`CHANGELOG*.md`）
- `src/backend/` — MoonBit 1.0 Native 后端（`types.mbt`、`domain.mbt`、`db.mbt`、`dootask.mbt`、`router.mbt`、`backend_test.mbt`、`cmd/server/main.mbt`）
- `src/frontend/` — React 19 + Vite 7 + Tailwind v4 SPA（`base: '/apps/helpdesk/'`，别名 `@/`）
- `src/packages/` — 同步自 `_moonbit-kit/` 的共享底座（`plugin-kit`、`dootask-tools`）
- `src/Dockerfile` — 3 阶段构建（`node:22-slim` -> `debian:bookworm-slim` MoonBit Native -> `gcr.io/distroless/cc-debian12`）

## 关键约定与避坑

- **100% SQLite 原地升级兼容**：数据库固定为 `${DATA_DIR}/helpdesk.db`（兼容 `HELPDESK_DB_PATH`），上传目录固定为 `${DATA_DIR}/uploads`（兼容 `HELPDESK_UPLOADS_DIR`），`0.4.0/docker-compose.yml` 保持卷名 `helpdesk-data:/app/data`，表结构与列迁移完全幂等兼容旧 `0.3.1` 数据。
- **路由与前缀**：`0.4.0/nginx.conf` 使用 `proxy_pass http://helpdesk:3000/;` 剥离 `/apps/helpdesk/` 前缀（`client_max_body_size 32m`）；后端 `router.mbt` 同时兼容 `/api/*` 与 `/apps/helpdesk/api/*`（支持 `doo app call` 直连容器）；缺失 `/assets/*` 严格返回 `404`。
- **内部/外部隐私隔离**：`/portal`、`/track/:token` 与 `/api/public/*` 严禁泄露任何内部备注（`visibility === 'internal'`）、自动分派系统日志、研发任务关联、未公开 FAQ（`published = 0`）或主工单 `trackToken`。
- **鉴权与上传安全**：所有内部 `/api/*`（除 `/api/health`、`/api/public/*`、`/api/downloads/*`、`/api/portal*`、图片 `GET /api/uploads/:id`）无有效 Bearer Token 必返回 `401`；所有附件与门户 Logo 上传经 `@plugin_kit.validate_upload` 严格拦截 `.svg/.html/.js/.php/.exe` 及伪装脚本（Logo 仅允许光栅图 `.png/.jpg/.jpeg/.webp/.gif`），非法文件必返回 `400`。
- **报表导出与短链**：前端 SheetJS 生成双工作表 `.xlsx`（`工单明细` + `队列统计汇总`）经 `POST /api/exports` 换取 60s 一次性下载短链（`GET /api/downloads/:token`，二次 GET 返回 `404`），并保留 CSV 导出兼容。
- **UI 规范**：0 个原生 `<select>`（全量 Radix `AppSelect`）、`useAnimatedPresence` 平滑进出场且退场内容冻结、SWR 切 Tab 零骨架屏闪烁、`/portal` 与 `/track/:token` 支持 `?embed=1&hideHeader=1&theme=dark` 真透明嵌入与 `ResizeObserver` 高度同步。
