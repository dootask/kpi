# Bookings 插件开发指引

## 仓库定位
- 插件 ID：`bookings`，当前版本：`0.1.0`，形态 A（前后端自建镜像 `dootask/bookings:0.1.0`，目标镜像 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置每分钟会前 15 分钟提醒定时扫描（`run_periodic`）与静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `qrcode` + `xlsx`（SheetJS 前端构造双工作表 `.xlsx` 经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/bookings/'`
2. `0.1.0/nginx.conf`：`location /apps/bookings/ { proxy_pass http://bookings:3000/; }`（剥离前缀）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/bookings/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/bookings/api/*`，静态资源经 `@plugin_kit.serve_static` 托管（缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 鉴权与安全边界
- 所有内部 `/api/*`（除 `/api/health`、`/api/public/*` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效一律返回 `HTTP 401`。
- 一次性短链 `/api/downloads/:token` 消费后二次 GET 必返回 `404`。
- 对外公开接口 `/api/public/*` 只返回最小脱敏字段，严禁泄露 `hostNotes`、`hostUserId`、`ownerId` 或 `createdBy`。
- `0.1.0/config.yml` 的 `permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。
- 预约创建与改期必须通过 SQLite `BEGIN IMMEDIATE` 事务防并发超卖（冲突返回 `HTTP 409` 且 `code: "SLOT_CONFLICT"`）。

## UI 与宿主集成硬规则
- 沉浸式无边框顶栏（`bg-transparent`），避让 `--capsule-top` / `--capsule-inset` / `--overlay-top` / `--safe-area-bottom`（禁止 CSS `env()`）。
- 零原生 `<select>`，所有下拉统一用 `src/frontend/src/components/AppSelect.tsx`（Radix Select + `EMPTY_SENTINEL` + `Portal` + `overlayCollisionPadding()`）。
- 公开页 `/b/:slug` 与 `/manage/:token` 支持 `?embed=1`、`hideHeader=1`、`theme=light|dark`、`lang=zh|en` 并透传参数，发送 `dootask:bookings:resize` 与 `dootask:bookings:booked` postMessage。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/bookings:0.1.0 -f src/Dockerfile src`
