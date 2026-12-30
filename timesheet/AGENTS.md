# Timesheet 插件开发指引

## 仓库定位
- 插件 ID：`timesheet`，当前版本：`0.4.0`，形态 A（前后端自建镜像 `dootask/timesheet:0.4.0`，目标镜像 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置每分钟漏填提醒定时扫描（`@plugin_kit.run_periodic`）与静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `xlsx`（SheetJS 前端构造双工作表 `.xlsx`：`工时明细` + `项目汇总`，经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/timesheet/'`
2. `0.4.0/nginx.conf`：`location /apps/timesheet/ { proxy_pass http://timesheet:3000/; }`（剥离前缀）
3. `0.4.0/config.yml`：`menu_items[0].url: "apps/timesheet/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/timesheet/api/*`，静态资源经 `@plugin_kit.serve_static` 托管（缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## SQLite 兼容性与安全边界
- **100% 兼容旧 `0.3.1` 数据卷**：数据卷名保持 `timesheet-data:/app/data`，数据库文件名 `timesheet.db`，表结构（`timesheets`、`time_entries`、`running_timers`、`sys_settings`、`project_budgets`、`work_calendar_overrides`）与列名 100% 一致，仅幂等建表与 `PRAGMA table_info` 补列。
- **鉴权红线**：所有内部 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效一律返回 `HTTP 401`。
- **一次性短链**：`/api/downloads/:token` 消费后二次 GET 必返回 `404`。
- `0.4.0/config.yml` 的 `permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。
- **定时调度与通知**：漏填提醒走 `@plugin_kit.run_periodic`，后台私信复用持久化在 `sys_settings` 的「工时助手」`bot_token`，深链消费后用 `history.replaceState` 清理 query。

## UI 与宿主集成硬规则
- 沉浸式通透无边框顶栏（`bg-transparent`，`header.bottom -> firstContentBlock.top = 16px`），`28×28` `#84c56a` 图标盒 + 5 页签分段胶囊轨 + 严格垂直居中 18px 数字角标，避让 `--capsule-top` / `--capsule-inset` / `--overlay-top` / `--safe-area-bottom`（禁止 CSS `env()`）。
- 零原生 `<select>`，所有下拉统一用 `AppSelect`（Radix Select + `EMPTY_SENTINEL` + `Portal` + `overlayCollisionPadding()`）。
- 弹窗/抽屉平滑进出场动效且退场内容冻结，5 个页签采用内存级 SWR 缓存实现切 Tab 零骨架屏闪烁，390×844 零横向溢出。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/timesheet:0.4.0 -f src/Dockerfile src`
