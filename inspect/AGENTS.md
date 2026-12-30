# inspect — DooTask 二维码扫码巡检与维保插件开发指引

## 仓库定位
- 插件 ID：`inspect`，当前版本：`0.1.0`，形态 A（前后端自建镜像 `dootask/inspect:0.1.0`，目标镜像 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 `${DATA_DIR}/inspect.db` + `dootask/tools` + `dootask/plugin_kit`），内置每 5 分钟漏检扫描（`@plugin_kit.run_periodic`）与预压缩 `.br`/`.gz` 静态 SPA 托管（`@plugin_kit.serve_static_with_headers`）。
  - **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + 懒加载 `qrcode`、`xlsx`、扫码页与 A4 贴纸打印页。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/inspect/'`
2. `0.1.0/nginx.conf`：`location /apps/inspect/ { proxy_pass http://inspect:3000/; }`（剥离前缀）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/inspect/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容 `/api/*` 与 `/apps/inspect/api/*`，静态资源经 `@plugin_kit.serve_static_with_headers` 托管（缺失 `/assets/*` 返回 `404`，其余 SPA 路由如 `/scan/:code`、`/print` 回退 `index.html`）。

## 安全与鉴权红线
- 除 `/api/health`、60 秒一次性 `/api/downloads/:token` 及受控免登扫码 `/api/public/scan/:code*` 外，所有内部 `/api/*` 强制校验 `Authorization: Bearer <token>`，缺失或无效一律返回 `HTTP 401`。
- 公开扫码接口 `/api/public/scan/:code` 严格隐私隔离，严禁泄露 `ownerId`、`ownerName`、`verifyCode`、`alertDialogId` 或内部工单信息；未开启免登扫码时拒绝外部请求（`HTTP 403`）。
- 现场照与整改照上传严格执行 JPG/PNG/WebP 白名单，严禁 SVG/HTML/JS 及伪装魔数文件（返回 `HTTP 400`）；预览与下载统一经 60 秒一次性短链 `/api/downloads/:token`（二次 GET 返回 `404`）。
- 点位扫码 Token 与防伪校验码全部使用 `@plugin_kit.random_hex` / `@plugin_kit.random_bytes` 密码学随机源，严禁 `Math.random`。
- 调用 `@plugin_kit.format_date_utc` 仅允许传入毫秒时间戳（`Int64`）。

## UI 与宿主集成硬规则
- 通透无底边 `<header>`（28×28 `#84c56a` 图标盒），桌面 `>=768px` 全宽 `px-6`（禁止 `max-w-6xl mx-auto`），`header.bottom -> firstContent.top = 16px`，移动端页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden`。
- 0 原生 `<select>`（全部使用 `src/frontend/src/components/AppSelect.tsx`），控件高度统一 `h-10 md:h-8`。
- 选人/选群调用原生 `selectUsers`（选群 `includeGroups: true, onlyGroups: true`），头像使用 `fetchUsers` 真实圆形头像 + `whitespace-nowrap shrink-0`。
- `addTask` 纯文本转安全 HTML `<p>` 段落；抽屉/弹窗退场内容冻结防抖动；切 Tab/筛选采用 SWR 静默刷新无骨架屏闪烁。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/inspect:0.1.0 -f src/Dockerfile src`
