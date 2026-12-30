# uptime — DooTask 服务巡检与状态页插件

## 仓库定位
- 插件 ID：`uptime`，当前版本：`0.1.0`，形态 A（前后端自建镜像 `dootask/uptime:0.1.0`，目标镜像 ≤ 42 MB，实测 ~31 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit` + 极薄 OpenSSL C FFI `probe_native.c` 链接 `-lssl -lcrypto`），内置每分钟巡检与 SSL 证书预警定时调度（`@plugin_kit.run_periodic`）与静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `xlsx`（SheetJS 前端构造双工作表 `.xlsx` 经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 目录结构
- `config.yml`、`logo.svg`、`README*.md` — 顶层商店元数据
- `0.1.0/` — A 型真实版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`ai-kb/`、`CHANGELOG*.md`）
- `src/backend/` — MoonBit 1.0 Native 后端与 `probe_native.c`（OpenSSL TLS 证书检测、HTTP/HTTPS/TCP/DNS 异步后台线程探针）
- `src/frontend/` — React 19 + Vite 7 + Tailwind v4 SPA
- `src/packages/` — 同步的 `plugin-kit` 与 `dootask-tools`
- `src/Dockerfile` — 3 阶段双架构镜像（`linux/amd64,linux/arm64`，运行态基于 `gcr.io/distroless/cc-debian12` + `libssl.so.3`/`libcrypto.so.3`）

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/uptime/'`
2. `0.1.0/nginx.conf`：`location /apps/uptime/ { proxy_pass http://uptime:3000/; }`（剥离前缀）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/uptime/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/uptime/api/*`，静态资源经 `@plugin_kit.serve_static` 托管（缺失 `/assets/*` 返回 `404`，其余 SPA 路由如 `/s/:slug` 回退 `index.html`）。

## 鉴权与安全硬红线
- **内部鉴权**：除 `/api/health`、`/api/public/*` 与 60 秒一次性 `/api/downloads/:token` 外，所有 `/api/*` 强制验证 `Authorization: Bearer <token>`，缺失或无效一律返回 `HTTP 401`。
- **一次性短链**：`/api/downloads/:token` 消费后二次 GET 必返回 `404`。
- **SSRF 防护**：新建/更新/立即测试监控项统一经 `@plugin_kit.check_ssrf_url` + 链路本地规则校验，云元数据（`169.254.169.254`、`100.100.100.200`、`metadata.google.internal`、`fd00:ec2::254` 等）始终返回 `HTTP 400`，且 C 探针在 `getaddrinfo` 解析后连接前再次逐一复核 IP；`UPTIME_ALLOW_PRIVATE_NET` 默认 `true` 支持企业内网探活，设为 `false` 时额外屏蔽 RFC1918/回环地址。
- **品牌 Logo 安全**：上传经 `@plugin_kit.validate_upload` 校验，仅允许真实 `png/jpg/jpeg/webp/gif`（≤ 2 MB），`.svg`/`.html`/`.js` 及伪装魔数文件必返回 `HTTP 400`。
- **公开接口脱敏**：`/api/public/status/:slug` 仅返回最小脱敏字段，绝不泄露探测目标 URL、请求头、Heartbeat Token、内部报错堆栈或告警群 ID；心跳推入同时支持 `/api/public/heartbeat/:token` 与 `/api/public/push/:token`。

## UI 与宿主集成硬规则
- 通透无边框顶栏（`bg-transparent`，`header.bottom -> firstContentBlock.top = 16px`），`28×28` `#84c56a` 图标盒，分段胶囊轨，避让 `--capsule-top` / `--capsule-inset` / `--overlay-top` / `--safe-area-bottom`（严禁 CSS `env()`）。
- 零原生 `<select>`（全部用 `AppSelect`），无手动语言切换按钮，接入 `connectBackLayers` 返回栈与 `useAnimatedPresence` 退场内容冻结防抖动。
- 公开状态页 `/s/:slug` 支持 `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en` 真透明嵌入与 `dootask:uptime:resize` 高度同步。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端构建：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/uptime:0.1.0 -f src/Dockerfile src`
