# quotes — DooTask 客户报价单与对账确认插件

## 仓库定位
- 插件 ID：`quotes`，当前版本：`0.1.0`，形态 A（自建镜像 `dootask/quotes:0.1.0`，目标体积 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置产品价格目录库、多版本报价修订（v1 → v2 → v3）、多币种价税分离与毛利率测算、免登录客户查看严格脱敏（剥离成本与毛利）、电子签字确认 SHA-256 防篡改锁定（`HTTP 409 QUOTE_LOCKED`）、客户确认自动推送 DooTask 消息通知、60 秒一次性短链与预压缩静态 SPA 托管。
  - **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `xlsx`（按需动态加载构造双工作表 `.xlsx`：「报价与转化汇总」+「报价明细台账」及产品价格表导入导出，经 `POST /api/exports` 换取 60 秒一次性短链）+ `qrcode`（按需动态加载生成分享二维码）+ Canvas 手写签名板。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/quotes:0.1.0 -f src/Dockerfile src`

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/quotes/'`
2. `0.1.0/nginx.conf`：`location /apps/quotes/ { proxy_pass http://quotes:3000/; }`（剥离前缀，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/quotes/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/quotes/api/*`，免登录客户链接为 `/apps/quotes/q/:token`（由 SPA fallback 渲染公开确认页），静态资源经 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 `404`，其余 SPA 路由回退 `index.html`）。

## 数据安全与业务红线
- **鉴权与权限隔离**：所有内部 `/api/*`（除 `/api/health`、60 秒一次性 `/api/downloads/:token` 及免登录客户接口 `/api/public/quotes/:token*`）强制验证 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`。`QUOTES_ADMIN_USER_IDS`（及系统管理员）具备全量查看、价格库与企业配置权限，普通销售成员仅可见自己负责、抄送或创建的报价与对账单。
- **对外严格脱敏**：`/api/public/quotes/:token` 及公开确认页严格隐藏内部成本价（`costPrice`/`costTotal`/`lineCost`）、预估毛利/毛利率（`grossProfit`/`grossMargin`）及内部备注（`internalNotes`）。
- **已确认防篡改锁定**：客户在线确认时后端计算完整单据内容 SHA-256 摘要与确认时间锁存；已确认单据严禁直接修改或作废/删除（返回 `HTTP 409 QUOTE_LOCKED`），须通过「另存为新版本」发起修订。
- **时间与令牌红线**：`@plugin_kit.format_date_utc` 只传毫秒 Int64；所有分享令牌、单据 ID 与下载短链均使用密码学随机 `@plugin_kit.generate_token` / `random_hex`。
- **主程序调用约定**：`0.1.0/config.yml` 的 `permissions` 不带 `api/` 前缀；后端 `DooTaskClient` 调主程序必须带 `/api/` 前缀。

## UI 与宿主集成硬规则
- 通透无边框沉浸式顶栏（28×28 `#84c56a` 图标盒，桌面 `>=768px` 全宽 `px-6`，`header.bottom -> firstContent.top = 16px`，移动端顶栏隐藏次要导出按钮，主按钮精简，移动端一级页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden` 零溢出），避让 `--capsule-top`/`--capsule-height`/`--capsule-inset`/`--overlay-top`/`--safe-bottom`（禁止 CSS `env()`）。
- 零原生 `<select>`（统一 `AppSelect.tsx`，筛选胶囊自适应 `max-w-[180px]` + `gap-2` 禁止定宽包裹）；零原始 Emoji（全部 Lucide 图标）；`:root { --block-hover: #f7f8fa; }` 且独立悬浮白卡片统一 `.qt-card-hover`；`?embed=1` 强制 `html.qt-embed { color-scheme: normal !important; background-color: transparent !important; }` 真透明画布；选人走原生 `selectUsers`，头像走 `fetchUsers` 真实圆形头像；iOS 日期框垂直居中防溢出；`addTask` 安全 HTML `<p>` 段落；双 Tab 分享弹窗与抽屉退场冻结；切 Tab/筛选静默刷新无闪烁。
