# shortlinks — 短链活码插件

## 仓库定位
- 插件 ID：`shortlinks`，版本：`0.1.0`，形态 A（自建镜像 `dootask/shortlinks:0.1.0`）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置短链 302 跳转、动态活码多卡片轮询与修改历史、SSRF/非法协议拦截（`@plugin_kit.check_ssrf_url`）、口令保护、起止有效期与最大访问次数限制、匿名化扫码点击采集与多维统计、CSV 导出、图片上传校验（`@plugin_kit.validate_upload`）及预压缩 `.br`/`.gz` SPA 静态资源托管。
  - **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 + `radix-ui` + `qrcode` + `@dootask/tools` 3.x。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/shortlinks:0.1.0 -f src/Dockerfile src`

## 前缀与路由一致性
1. `src/frontend/vite.config.ts`：`base: '/apps/shortlinks/'`
2. `0.1.0/nginx.conf`：`location /apps/shortlinks/ { proxy_pass http://shortlinks:3000/; }`
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/shortlinks/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：兼容剥离前缀 `/api/*`、`/r/:code`、`/p/:code` 及直连 `/apps/shortlinks/*`；静态资源经 `@plugin_kit.serve_static_with_headers` 托管（`.br`/`.gz` 零 CPU 协商 + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 `404`，SPA 回退 `index.html`）。

## 安全与 OEM 白标红线
- 所有面向终端用户的界面文案、报错提示、README、CHANGELOG、ai-kb 与 `config.yml` 标签描述严禁硬编码特定宿主品牌词，保持 OEM 白标中性。
- 所有内部 `/api/*`（除 `/api/health`、`/api/public/*`、`/api/uploads/*` 只读图片外）强制校验 `Authorization: Bearer <token>`。
- 所有目标跳转 URL 强制经 `@plugin_kit.check_ssrf_url(..., block_private=true)` 校验，仅放行公网 `http://`/`https://`。
- UI 100% 遵循 `../UI_GUIDELINES.md`：语义 Token、无边框色块分层、顶栏与胶囊对齐、抽屉关闭按钮左置与退场内容冻结、零原生 `<select>`（统一 `AppSelect`）、零 Emoji（全 Lucide 图标）、`?embed=1` 真透明画布与 `dootask:shortlinks:resize` 高度同步。
