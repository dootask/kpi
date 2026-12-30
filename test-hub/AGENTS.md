# test-hub — DooTask 测试用例与发版质检插件

**100% MoonBit 1.0 Native 单二进制后端 + React 19 Vite SPA 前端**（Tailwind v4 + SQLite `better-sqlite3` -> `moonbit-community/sqlite3` WAL），协议 v2，挂载路径 `/apps/test-hub`，镜像基于 `gcr.io/distroless/cc-debian12`（体积 ≤ 35 MB）。

## 常用命令

- **MoonBit 后端测试（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- **MoonBit 后端构建（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- **前端类型检查与构建（`src/frontend/`）**：`npx tsc --noEmit && pnpm build`
- **同步共享底座**：`/home/coder/workspaces/dootask-plugins/_moonbit-kit/sync_kit.sh /home/coder/workspaces/dootask-plugins/test-hub`
- **本地容器镜像**：`docker build -t dootask/test-hub:0.1.0 -f src/Dockerfile src`

## 目录结构

- `config.yml`、`logo.svg`、`README*.md` — 顶层商店元数据
- `0.1.0/` — A 型真实版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`ai-kb/`、`CHANGELOG*.md`）
- `src/backend/` — 100% MoonBit 1.0 Native HTTP 服务与 SQLite WAL 持久化（`cmd/server/main.mbt`、`types.mbt`、`domain.mbt`、`db.mbt`、`dootask.mbt`、`router.mbt`、`backend_test.mbt`）
- `src/frontend/` — React 19 + Vite 7 + Tailwind v4 SPA 前端（`base: '/apps/test-hub/'`，SheetJS 前端 `.xlsx` 模板/导入/导出）
- `src/packages/` — 共享底座（`plugin-kit`、`dootask-tools`）
- `src/Dockerfile` — 3 阶段双架构构建（`node:22-slim` -> `debian:bookworm-slim` MoonBit Native -> `gcr.io/distroless/cc-debian12`）

## 关键约定与避坑

- **basePath 与代理一致**：前端 `vite.config.ts` 设 `base: '/apps/test-hub/'`；`0.1.0/nginx.conf` 用 `proxy_pass http://test-hub:3000/;` 剥掉 `/apps/test-hub/` 前缀，后端同时兼容 `/api/*` 与 `/apps/test-hub/api/*`，静态 SPA 由 `plugin-kit` `serve_static` 托管并防路径穿越（缺失 `/assets/*` 返回 `404`）。
- **鉴权与安全边界**：全部内部 `/api/*`（除 `/api/health`、`/api/downloads/*`、`/api/public/reports/*`）必须验证 `Authorization: Bearer <dta_...>`，无 Token 或无效 Token 必返回 `HTTP 401`；公开报告接口走 `/api/public/reports/:token` 且仅返回最小脱敏统计字段；服务端调用 DooTask API 路径必须带 `/api/` 前缀，`0.1.0/config.yml` 的 `permissions` 不带 `api/` 前缀。
- **Excel 安全与一次性短链**：前端使用 `xlsx@^0.18.5`（SheetJS）生成 `.xlsx` 模板、用例库导出与双工作表发版质检报告（自动计算中英文 `!cols` 列宽），Base64 提交 `POST /api/exports` 换取 60 秒一次性短链 `/apps/test-hub/api/downloads/:token`（第二次 GET 必返回 `404`），保留 `?format=csv` 兼容；导入前后端双层校验扩展名（仅 `.xlsx`/`.csv`）、MIME、ZIP 魔数 `PK` 与 XSS/HTML/SVG 注入拦截。
- **SQLite WAL 与演示种子**：持久化至 `${DATA_DIR}/test-hub.db`，首次启动幂等写入 5 模块 + 8 用例 + 1 进行中发版计划（支持 `TEST_HUB_SKIP_SEED=1` 或 `TESTHUB_SKIP_SEED=true` 跳过）。
- **UI 对齐宿主**：通透无边框顶栏（`28×28` `#84c56a` 图标盒），最多 3 个一级 Tab（`用例库`/`测试计划`/`质检报告`），零原生 `<select>`（统一 Radix `AppSelect`），严格跟随宿主主题与语言，接入 `connectBackLayers`、`useAnimatedPresence` 与 SWR 切 Tab 零闪烁缓存。
