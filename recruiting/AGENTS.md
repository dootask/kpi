# recruiting — DooTask 轻量招聘与面试看板插件

## 仓库定位
- 插件 ID：`recruiting`，当前版本：`0.1.0`，形态 A（前后端自建镜像 `dootask/recruiting:0.1.0`，目标镜像 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置 Multipart 简历安全上传、60 秒一次性短链下载与静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `qrcode` + `xlsx`（SheetJS 前端构造双工作表 `.xlsx` 经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/recruiting/'`
2. `0.1.0/nginx.conf`：`location /apps/recruiting/ { proxy_pass http://recruiting:3000/; }`（前缀剥离，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/recruiting/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/recruiting/api/*`，静态资源经 `@plugin_kit.serve_static` 托管（缺失 `/assets/*` 返回 `404`，其余 SPA 路由 `/careers`、`/j/*` 回退 `index.html`）。

## 鉴权与安全边界
- 所有内部 `/api/*`（除 `/api/health`、`/api/public/*` 与 60 秒一次性 `/api/downloads/:token`）必须校验 `Authorization: Bearer <token>`，缺失或无效一律返回 `HTTP 401`。
- 免登录公开接口统一走 `/api/public/*`，仅返回最小脱敏职位字段，绝不泄露 `ownerId`、`interviewers`、`createdBy` 或内部 ID。
- 简历附件上传统一走 `@plugin_kit.parse_multipart` + `@plugin_kit.validate_upload`：仅允许 `.pdf/.doc/.docx` 且 ≤ 10MB，严格拦截 `.svg/.html/.js/.php/.exe/.sh` 及伪装脚本的 `.pdf`（全部返回 `HTTP 400`）。
- 简历预览/下载与报表导出均经 `@plugin_kit.ShortLinkStore` 签发 **60 秒一次性短链**（`POST /api/downloads/sign`、`POST /api/exports` → `GET /api/downloads/:token`），内联 PDF 带 `X-Content-Type-Options: nosniff` + `Content-Security-Policy: default-src 'none'; sandbox`，二次 GET 必返回 `HTTP 404`。
- `0.1.0/config.yml` 的 `permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀（如 `/api/contacts/departments`）。

## 公开页与 `?embed=1` 嵌入
- 公开汇总页 `/apps/recruiting/careers` 与单职位投递页 `/apps/recruiting/j/<slug>` 支持 `embed=1`、`hideHeader=1`、`theme=light|dark`、`lang=zh|en` 且跳转透传参数；
- `ResizeObserver` 发送 `{ type: 'dootask:recruiting:resize', height }`，投递成功发送 `{ type: 'dootask:recruiting:applied', jobSlug, applicationCode }`。

## UI 与宿主集成硬规则
- 沉浸式无边框顶栏（`bg-transparent`），避让 `--capsule-top` / `--capsule-inset` / `--overlay-top` / `--safe-area-bottom`（禁止 CSS `env()`），严格跟随宿主浅/深色主题与语言。
- 零原生 `<select>`，所有下拉统一用 `src/frontend/src/components/ui/AppSelect.tsx`（Radix Select + `EMPTY_SENTINEL` + `Portal` + `overlayCollisionPadding()`）。
- 关键操作走 `dialog.confirm`。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/recruiting:0.1.0 -f src/Dockerfile src`
