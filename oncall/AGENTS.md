# oncall — DooTask 值班排班与轮值中心插件

## 仓库定位
- 插件 ID：`oncall`，当前版本：`0.2.0`，形态 A（前后端自建镜像 `dootask/oncall:0.2.0`，镜像体积 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置每分钟值班提醒定时扫描（`@plugin_kit.run_periodic`）与静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `xlsx`（SheetJS 前端构造与原版一致的双工作表 `.xlsx` 经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 目录结构
- `config.yml`、`logo.svg`、`README*.md` — 顶层商店元数据
- `0.1.0/` — 历史已发布版本（**只读归档，严禁修改**）
- `0.2.0/` — 当前版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`ai-kb/`、`CHANGELOG*.md`）
- `src/backend/` — MoonBit 1.0 Native 后端源码与单测
- `src/frontend/` — React 19 Vite SPA 前端源码
- `src/packages/` — `plugin-kit` 与 `dootask-tools` 共享底座
- `src/Dockerfile` — 3 阶段双架构构建（`node:22-slim` + `debian:bookworm-slim` + `gcr.io/distroless/cc-debian12`）

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/oncall/'`
2. `0.2.0/nginx.conf`：`location /apps/oncall/ { proxy_pass http://oncall:3000/; }`（剥离前缀）
3. `0.2.0/config.yml`：`menu_items[0].url: "apps/oncall/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/oncall/api/*`，静态资源经 `@plugin_kit.serve_static` 托管（缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 数据兼容与安全红线
- **100% SQLite 原地兼容 `0.1.0`**：挂载卷 `oncall-data:/app/data`，数据库文件 `/app/data/oncall.db`，7 张表名与列名与 `0.1.0` 完全一致，仅做幂等 `CREATE TABLE IF NOT EXISTS`，不丢失旧版排班组、班次模板、排班记录、换班申请、交接单与 `sys_settings`。
- **鉴权红线**：所有内部 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效一律返回 `HTTP 401`。
- **一次性短链**：`POST /api/exports` 与 `POST /api/downloads/sign` 签发 60 秒一次性下载短链，消费后二次 `GET` 必返回 `404`。
- **主程序调用与权限**：`0.2.0/config.yml` 的 `permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。
- **角标与定时提醒**：`badge_clear_on_open: false`，换班/代班状态变更时通过 `set_app_badge` 同步目标用户待处理计数；提醒走 `@plugin_kit.run_periodic`，复用持久化在 `sys_settings` 的「值班助手」`bot_token`，纯文本加粗标题不含 emoji 并附 `.open-micro-app` 卡片。
- **生态开放接口**：`GET /apps/oncall/api/current-oncall?schedule=<slug_or_id>&at=<iso>`（含跨天夜班精准判定）供主程序 AI 与跨插件生态调用。

## UI 与宿主集成硬规则
- 通透无边框顶栏（`bg-transparent`、`header.bottom -> firstContentBlock.top = 16px`），`28×28` `#84c56a` 图标盒，分段胶囊轨与垂直居中角标，仅顶栏保留唯一「自动排班」按钮。
- 避让 `--capsule-top` / `--capsule-inset` / `--overlay-top` / `--safe-bottom`（禁止 CSS `env()`）。
- 零原生 `<select>`，统一使用 `src/frontend/src/components/ui/AppSelect.tsx`（Radix Select）。
- 抽屉与弹窗具备平滑进出场动效且退场内容冻结防抖动；切 Tab 使用内存 SWR 缓存零骨架屏闪烁。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/oncall:0.2.0 -f src/Dockerfile src`
