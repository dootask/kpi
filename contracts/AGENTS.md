# contracts — DooTask 合同台账与回款续签插件

## 仓库定位
- 插件 ID：`contracts`，当前版本：`0.2.0`（保留 `0.1.0/` 历史快照零改动），形态 A（自建镜像 `dootask/contracts:0.2.0`，目标体积 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置每小时到期与逾期回款扫描（`run_periodic`）、Multipart 安全上传与静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `xlsx`（SheetJS 前端构造双工作表 `.xlsx`：「合同台账」+「收付款计划」，经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/contracts:0.2.0 -f src/Dockerfile src`

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/contracts/'`
2. `0.2.0/nginx.conf`：`location /apps/contracts/ { proxy_pass http://contracts:3000/; }`（剥离前缀，`client_max_body_size 32m`）
3. `0.2.0/config.yml`：`menu_items[0].url: "apps/contracts/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/contracts/api/*`，静态资源经 `@plugin_kit.serve_static` 托管（缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 数据兼容性与安全红线
- **100% 兼容 `0.1.0` 原地升级**：数据库路径 `${DATA_DIR}/contracts.db`（卷 `contracts-data:/app/data`）、扫描件目录 `${DATA_DIR}/uploads`，表名（`contracts`、`payment_plans`、`alert_logs`、`uploaded_files`、`sys_settings`）与列名完全一致，仅幂等建表。
- **鉴权与权限隔离**：所有内部 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`；`CONTRACT_ADMINS` 与系统管理员可见全公司台账并修改提醒设置，普通成员仅可见自己负责、抄送或创建的合同。
- **上传与下载安全**：附件上传经 `@plugin_kit.validate_upload` 严格拦截 `.svg/.html/.js/.php/.exe` 及伪装脚本返回 `HTTP 400`；一次性下载短链 `/api/downloads/:token` 消费后二次 GET 必返回 `404`。
- **主程序调用约定**：`0.2.0/config.yml` 的 `permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀（如 `/api/project/lists`）。

## UI 与宿主集成硬规则
- 通透无边框沉浸式顶栏（`bg-transparent`，`header.bottom -> firstContentBlock.top = 16px`），避让 `--capsule-top`/`--capsule-height`/`--capsule-inset`/`--overlay-top`/`--safe-bottom`（禁止 CSS `env()`）。
- 严格跟随宿主浅/深色主题与语言（禁止手动语言切换按钮），关键状态变更走原生 `dialog.confirm`。
- 零原生 `<select>`，所有下拉统一用 `src/frontend/src/components/AppSelect.tsx`；KPI 卡片选中态用 `ring-inset`；抽屉/弹窗退场内容冻结防抖动；切 Tab 采用 SWR 策略零骨架屏闪烁。
