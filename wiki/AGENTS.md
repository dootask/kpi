# Wiki 插件开发指引

## 仓库定位
- 插件 ID：`wiki`，当前版本：`0.1.0`，形态 A（前后端自建镜像 `dootask/wiki:0.1.0`，目标镜像 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + 全文索引引擎 + `dootask/tools` + `dootask/plugin_kit`），支持静态 SPA 预压缩托管（`@plugin_kit.serve_static_with_headers`）与 60 秒一次性短链下载。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `qrcode`（懒加载）+ `xlsx`（懒加载，前端构造多表 `.xlsx` 经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/wiki/'`
2. `0.1.0/nginx.conf`：`location /apps/wiki/ { proxy_pass http://wiki:3000/; }`（剥离前缀）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/wiki/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/wiki/api/*`，静态资源经 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 鉴权与安全边界
- 所有内部 `/api/*`（除 `/api/health`、`/api/public/*` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效一律返回 `HTTP 401`。
- 一次性短链 `/api/downloads/:token` 消费后二次 GET 必返回 `404`。
- 对外公开接口 `/api/public/*` 严格只返回公开空间的 `published` 文档最小脱敏字段，严禁泄露私有空间、草稿、内部评论、已读签收名单、`ownerUserId`、`createdBy`、`allowedUserIds`、`allowedDeptIds` 等隐私字段。
- 图片上传严格校验白名单（`.jpg`/`.jpeg`/`.png`/`.gif`/`.webp` + 魔数 + 1024 字节伪装脚本嗅探），永久拒收 `.svg`/`.html`/脚本文件。
- Markdown 渲染严禁执行原始 HTML/script，`javascript:` / `vbscript:` / `data:text/html` 链接全部过滤。
- `0.1.0/config.yml` 的 `permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。

## UI 与宿主集成硬规则
- 通透无底边 `<header>`（28×28 `#84c56a` 图标盒），避让 `--capsule-top` / `--capsule-inset` / `--overlay-top` / `--safe-area-bottom`（禁止 CSS `env()`）。
- 桌面端 `>= 768px` 全宽 `px-6`（禁止 `max-w-6xl mx-auto`），`header.bottom -> firstContent.top = 16px`；移动端一级页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden`。
- 零原生 `<select>`，所有下拉统一用 `src/frontend/src/components/AppSelect.tsx`（Radix Select + `EMPTY_SENTINEL` + `Portal` + `overlayCollisionPadding()`）。
- 公开帮助中心 `/p/:spaceSlug` 与 `/p/:spaceSlug/:docSlug` 支持 `?embed=1`、`hideHeader=1`、`theme=light|dark`、`lang=zh|en`（`?embed=1` 保持真透明），自动发送 `dootask:wiki:resize` postMessage。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/wiki:0.1.0 -f src/Dockerfile src`
