# expenses — DooTask 费用报销与预算台账插件

## 仓库定位
- 插件 ID：`expenses`，当前版本：`0.1.0`，形态 A（自建镜像 `dootask/expenses:0.1.0`，目标体积 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置发票全局唯一查重锁、价税分离计算、费用红线软拦截、借款冲账、多级串行审批、财务批次打款、附件安全校验与预压缩静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `xlsx`（按需动态加载构造双工作表 `.xlsx`：「报销明细与进项税台账」+「银行代发打款清册」，经 `POST /api/exports` 换取 60 秒一次性短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/expenses:0.1.0 -f src/Dockerfile src`

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/expenses/'`
2. `0.1.0/nginx.conf`：`location /apps/expenses/ { proxy_pass http://expenses:3000/; }`（剥离前缀，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/expenses/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/expenses/api/*`，静态资源经 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 数据安全与业务红线
- **鉴权与角色权限**：所有 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`。`EXPENSES_ADMIN_USER_IDS`（及系统管理员）具备全量管理与配置权限，`EXPENSES_FINANCE_USER_IDS` 具备财务打款与借款放款权限，普通成员仅可见自己发起或参与审批的单据。
- **全局发票号码唯一查重锁**：`expense_items(invoice_no)` 局部唯一索引 + `BEGIN IMMEDIATE` 事务跨单校验，重复直接返回 `HTTP 409 INVOICE_DUPLICATE` 并指明已被哪张报销单占用。
- **发票附件与短链安全**：严格 MIME/后缀白名单（仅允许 `.jpg/.jpeg/.png/.webp/.pdf`，拒收 `.svg/.html/.js` 等返回 `HTTP 400`）；图片弹窗与 PDF 预览/下载均走 60 秒一次性短链 `/api/downloads/:token`，消费即失效。
- **时间与令牌红线**：`@plugin_kit.format_date_utc` 只传毫秒时间戳；所有随机令牌均使用 `@plugin_kit.generate_token` / `random_hex`，严禁 `Math.random`。
- **主程序调用约定**：`0.1.0/config.yml` 的 `permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。

## UI 与宿主集成硬规则
- 通透无边框沉浸式顶栏（28x28 `#84c56a` 图标盒，桌面 `>=768px` 全宽 `px-6`，`header.bottom -> firstContent.top = 16px`，移动端一级页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden`），避让 `--capsule-top`/`--capsule-height`/`--capsule-inset`/`--overlay-top`/`--safe-bottom`（禁止 CSS `env()`）。
- 零原生 `<select>`，所有下拉统一用 `src/frontend/src/components/AppSelect.tsx`；控件统一 `h-10 md:h-8`；选人走原生 `selectUsers`，头像走 `fetchUsers` 真实圆形头像 + `whitespace-nowrap shrink-0`。
- `addTask` 纯文本转安全 HTML `<p>` 段落；抽屉/弹窗退场动画冻结内容防抖动；切 Tab/筛选采用 SWR 静默刷新无骨架屏闪烁。
