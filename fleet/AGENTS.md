# fleet — DooTask 企业用车与车队管理插件

## 仓库定位
- 插件 ID：`fleet`，当前版本：`0.1.0`，形态 A（自建镜像 `dootask/fleet:0.1.0`，目标体积 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置防撞车 `BEGIN IMMEDIATE` 事务锁、出车/还车里程递增校验、单车月度成本与百公里成本核算、每 5 分钟证照/保养到期巡检（`@plugin_kit.run_periodic`）、照片白名单防 XSS 上传与预压缩静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `xlsx`（按需动态加载构造双工作表 `.xlsx`：「用车派车与里程明细」+「车辆运营成本与维保油电汇总」，经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/fleet:0.1.0 -f src/Dockerfile src`

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/fleet/'`
2. `0.1.0/nginx.conf`：`location /apps/fleet/ { proxy_pass http://fleet:3000/; }`（剥离前缀，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/fleet/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/fleet/api/*`，静态资源经 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 数据安全与业务红线
- **鉴权与角色权限**：所有 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`。`FLEET_ADMIN_USER_IDS`（及系统管理员）具备车辆建档、派车审批/改派、预警群设置与推送权限。
- **防撞车事务锁**：派车申请与审批改派必须在 SQLite `BEGIN IMMEDIATE` 事务中检查目标车辆状态（维修/停用返回 `HTTP 409 VEHICLE_UNAVAILABLE`）与时段重叠（与已批准/出车中重叠返回 `HTTP 409 VEHICLE_CONFLICT` 并指明冲突单号与用车人）。
- **出车/还车里程与留证安全**：还车校验 `endOdometer >= startOdometer`（否则返回 `HTTP 400 INVALID_ODOMETER`），自动累计 `tripDistanceKm` 并同步更新车辆总里程；照片附件仅允许 `.jpg/.jpeg/.png/.webp` 白名单（拒收 `.svg/.html/.js` 返回 `HTTP 400`），通过 60 秒一次性短链预览。
- **时间与令牌红线**：`@plugin_kit.format_date_utc` 只传毫秒 `Int64`；所有令牌均使用密码学随机生成器 `@plugin_kit.random_hex` / `generate_token`。
- **主程序调用约定**：`0.1.0/config.yml` 的 `permissions` / `service_permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。

## UI 与宿主集成硬规则
- 通透无边框沉浸式顶栏（28x28 `#84c56a` 图标盒，桌面 `>=768px` 全宽 `px-6`，`header.bottom -> firstContent.top = 16px`，移动端 390px 顶栏隐藏次要导出按钮、主按钮精简、一级页签 0 溢出），避让 `--capsule-top`/`--capsule-height`/`--capsule-inset`/`--overlay-top`/`--safe-bottom`（禁止 CSS `env()`）。
- 零原生 `<select>`（统一使用 `AppSelect.tsx`），筛选胶囊 `AppSelect` 自适应 `max-w-[180px]` + `gap-2`；零原始 Emoji（全用 Lucide 图标）；独立白卡片统一 `.fl-card-hover`。
- 选人/选群走原生 `selectUsers`，头像走 `fetchUsers` 真实圆形头像；`addTask` 纯文本转安全 HTML `<p>` 段落；抽屉退场冻结内容防闪烁；切 Tab/筛选 SWR 静默刷新无骨架屏闪烁。
