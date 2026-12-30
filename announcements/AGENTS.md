# 企业公告与必达回执（Announcements）— DooTask 插件

企业公告发布、组织树精准下发、必达回执签收、菜单未读角标同步、机器人推送与一键催办、对外公开只读页与 `iframe` 嵌入系统。appid `announcements`，当前版本 `0.2.0`，采用 **MoonBit 1.0 Native 单二进制后端 + React 19 Vite SPA 前端**（目标镜像 ≤ 35 MB，100% 兼容 `0.1.0` SQLite 数据与附件目录原地平滑升级），遵循 DooTask 应用协议 v2（主程序 `>= 1.11.0`，`@dootask/tools` 3.x）。

## 架构概览

- **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置每分钟定时发布/到期自动下线扫描（`@plugin_kit.run_periodic`）与静态 SPA 托管。
- **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `qrcode` + `xlsx`（SheetJS 前端构造回执统计 `.xlsx` / CSV 经 `POST /api/exports` 换取 60 秒一次性短链）。
- **共享底座（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 前缀与路由一致性（修改时必须同步）

1. `src/frontend/vite.config.ts`：`base: '/apps/announcements/'`
2. `0.2.0/nginx.conf`：`location /apps/announcements/ { proxy_pass http://announcements:3000/; }`（剥离前缀，含 `client_max_body_size 32m`）
3. `0.2.0/config.yml`：`menu_items[0].url: "apps/announcements/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/announcements/api/*`；静态资源经 `@plugin_kit.serve_static` 托管（缺失 `/assets/*` 必返 `404`，其余 SPA 路由如 `/p/:token` 回退 `index.html`）。

## 鉴权、存储与安全边界

- **鉴权红线**：所有内部 `/api/*`（除 `/api/health`、`/api/public/*` 与 60 秒一次性 `/api/downloads/:token`）必须携带有效 `Authorization: Bearer <token>`，缺失或无效一律返回 `HTTP 401`。
- **一次性短链**：`POST /api/downloads/sign` 与 `POST /api/exports` 签发 60 秒一次性短链 `/api/downloads/:token`，消费后二次 GET 必返回 `404`。
- **附件防 XSS**：`POST /api/uploads` 严格拦截 `.svg/.html/.js/.php/.exe` 等高危类型与前 1024 字节伪装脚本载荷（返回 `HTTP 400`）。
- **SQLite 原地兼容**：数据文件路径 `${DATA_DIR}/announcements.db`（默认 `/app/data/announcements.db`），附件目录 `${DATA_DIR}/uploads`，严格保持与 `0.1.0` 完全一致的表名、列名与卷名 `announcements-data:/app/data`，仅执行幂等 `CREATE TABLE IF NOT EXISTS`。
- **DooTaskClient 路径规范**：后端调主程序 API 必须带 `/api/` 前缀（如 `/api/contacts/departments`、`/api/users/search`、`/api/users/basic`）；`config.yml` 的 `permissions` 不带 `api/` 前缀。
- **公开页严格隔离**：`/apps/announcements/p/*` 与 `/api/public/*` 免登录只读，仅返回公告正文与绑定附件，绝不泄露内部已读/未读名单与内部评论；`embed=1` 下 `body` 与容器透明，通过 `ResizeObserver` 发送 `{ type: 'dootask:announcements:resize', height }`。
- **UI 硬规则**：`chrome: immersive`，通透无边框顶栏（`header.bottom -> firstContentBlock.top = 16px`），`28×28` `#84c56a` 图标盒，0 个原生 `<select>`（全 Radix `AppSelect`），语言自动跟随主程序（禁止手动切换按钮），重要操作走 `@dootask/tools` `dialog.confirm`。

## 常用验证命令

```bash
cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native
cd src/frontend && npx tsc --noEmit && pnpm build
docker build -t dootask/announcements:0.2.0 -f src/Dockerfile src
```

## 目录

`src/backend/` MoonBit 后端；`src/frontend/` React 19 Vite SPA 前端；`src/packages/` 共享 MoonBit 包；`src/Dockerfile` 三阶段 distroless 构建；`0.1.0/` 历史版本目录（只读勿改）；`0.2.0/` 当前版本目录；`.build.yml` 与 `.github/workflows/` CI/发版流水线。
