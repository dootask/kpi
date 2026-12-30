# inventory — DooTask 轻量进销存与仓库管理插件

## 仓库定位
- 插件 ID：`inventory`，当前版本：`0.1.0`，形态 A（自建镜像 `dootask/inventory:0.1.0`，目标体积 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置 SKU 唯一锁、移动加权平均成本核算、`BEGIN IMMEDIATE` 防负库存事务锁、跨仓调拨原子事务、库存盘点平账、低库存预警群通知、60 秒一次性短链与预压缩 `.br`/`.gz` 静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + 按需懒加载 `xlsx`（三工作表 `.xlsx` 导出 + 模板下载与批量导入）+ 按需懒加载 `qrcode`（商品二维码与 A4 货架条码贴纸批量打印）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/inventory:0.1.0 -f src/Dockerfile src`

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/inventory/'`
2. `0.1.0/nginx.conf`：`location /apps/inventory/ { proxy_pass http://inventory:3000/; }`（剥离前缀，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/inventory/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/inventory/api/*`，静态资源经 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 数据安全与业务红线
- **鉴权与角色权限**：所有 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）强制验证 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`。`INVENTORY_ADMIN_USER_IDS`（及系统管理员）具备仓库管理、配置与删除权限。
- **SKU 全局唯一锁**：`skus` 大小写不敏感唯一索引 + 校验，重复返回 `HTTP 409 SKU_DUPLICATE`。
- **防超卖事务锁**：销售出库与跨仓调拨在 SQLite `BEGIN IMMEDIATE` 事务内聚合校验可用库存，不足时立即回滚并返回 `HTTP 409 INSUFFICIENT_STOCK`，杜绝负库存。
- **移动加权平均成本**：采购入库原子重算 `new_avg_cost = (total_before * old_avg_cost + in_qty * in_price) / (total_before + in_qty)`；销售出库据此核算实时成本与单笔毛利。
- **XSS 与公式注入防护**：严格拦截包含 `<script`/`javascript:`/`onerror=`/`onload=`/`<svg`/`<iframe` 的恶意负载（返回 `HTTP 400`）；批量导入 `.xlsx` 自动剥离危险表格公式前缀。
- **时间与令牌红线**：`@plugin_kit.format_date_utc` 只传毫秒时间戳 `Int64`；所有随机令牌使用 `@plugin_kit.generate_token` / `random_hex`。
- **主程序调用约定**：`0.1.0/config.yml` 的 `permissions` 与 `service_permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。

## UI 与宿主集成硬规则
- 通透无底边沉浸式顶栏（28x28 `#84c56a` 图标盒），桌面 `>=768px` 全宽 `px-6`（禁止 `max-w-6xl`），`header.bottom -> firstContent.top = 16px`；移动端 390×844 顶栏隐藏次要导出按钮、主按钮精简、一级页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden` 零溢出。
- 零原生 `<select>`，统一使用 `src/frontend/src/components/AppSelect.tsx`（筛选胶囊严禁定宽包裹，自适应 `max-w-[180px]` + `gap-2`）；0 个原始 Emoji 字符（全用 Lucide 图标）。
- `:root { --block-hover: #f7f8fa; }`，所有独立悬浮白卡片使用 `.inv-card-hover`（纯白底 `var(--block)` + 柔和浮影 + 1px 主题绿内描边，深色模式适配）。
- 原生 `selectUsers` 选人/选群（`includeGroups: true, onlyGroups: true`）+ `fetchUsers` 真实圆形头像；iOS 日期框垂直居中防溢出；`addTask` 安全 HTML `<p>` 换行；抽屉/弹窗退场内容冻结；切 Tab/筛选 SWR 静默刷新无闪烁。
