# seals — DooTask 印章管理与用印台账插件

## 仓库定位
- 插件 ID：`seals`，当前版本：`0.1.0`，形态 A（自建镜像 `dootask/seals:0.1.0`，目标体积 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置印章外带事务互斥锁、停用挂失门禁、全年连续唯一用印编号（`SEAL-YYYY-NNNN`）、强制盖章留底扫描件归档门禁、多级审批、定时外带超期扫描（`@plugin_kit.run_periodic`）、不可篡改审计日志、附件白名单校验与预压缩静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `xlsx`（按需动态加载构造双工作表 `.xlsx`：「合规用印流水台账」+「印章使用频次与外带汇总」，经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/seals:0.1.0 -f src/Dockerfile src`

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/seals/'`
2. `0.1.0/nginx.conf`：`location /apps/seals/ { proxy_pass http://seals:3000/; }`（剥离前缀，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/seals/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/seals/api/*`，静态资源经 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 数据安全与内控红线
- **鉴权与角色权限**：所有 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`。`SEALS_ADMIN_USER_IDS`（及系统管理员）具备印章档案管理、全量台账查看、告警配置与审计查阅权限；印章保管人具备本人保管印章的确认盖章/确认借出/验章归还权限；普通成员仅可见自己发起、参与审批、担任同行监督人或保管的申请。
- **挂失/停用门禁与外带互斥锁**：已停用/挂失印章严禁发起申请或执行盖章（返回 `HTTP 409 SEAL_DISABLED`）；已被外带借出尚未归还的印章，任何并发外带借出申请或借出执行均在 `BEGIN IMMEDIATE` 事务锁内严格拦截返回 `HTTP 409 SEAL_CHECKED_OUT`。
- **强制盖章留底归档门禁**：对开启 `require_proof` 的印章，未上传盖章后照片/PDF 扫描件直接调用归档接口一律返回 `HTTP 409 PROOF_REQUIRED`。
- **附件与短链安全**：严格白名单（仅允许 `.jpg/.jpeg/.png/.webp/.pdf`，拒收 `.svg/.html/.js` 等返回 `HTTP 400`）；预览与下载统一通过 60 秒一次性短链 `/api/downloads/:token`，消费后二次访问必返回 `404`。
- **时间与令牌红线**：`@plugin_kit.format_date_utc` 只传毫秒 `Int64`；所有随机令牌均使用 `@plugin_kit.generate_token` / `random_hex`。
- **主程序调用约定**：`0.1.0/config.yml` 的 `permissions` 与 `service_permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。

## UI 与宿主集成硬规则
- 通透无边框沉浸式顶栏（28x28 `#84c56a` 图标盒，桌面 `>=768px` 全宽 `px-6`，`header.bottom -> firstContent.top = 16px`，移动端一级页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden`，移动端隐藏次要导出按钮），避让 `--capsule-top`/`--capsule-height`/`--capsule-inset`/`--overlay-top`/`--safe-bottom`（禁止 CSS `env()`）。
- 零原生 `<select>`（统一使用 `AppSelect`，筛选胶囊严禁定宽包裹，自适应 `max-w-[180px]` + `gap-2`）；零原始 Emoji（全用 Lucide 图标）；独立白卡片使用 `.sl-card-hover`；选人/选群走原生 `selectUsers`；真实圆形头像走 `fetchUsers`；`addTask` 安全 HTML `<p>` 换行；抽屉/弹窗退场冻结防抖动；切 Tab/筛选采用 SWR 静默刷新无闪烁。
