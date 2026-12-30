# kudos — DooTask 组织文化、赞赏积分与福利兑换插件

## 仓库定位
- 插件 ID：`kudos`，当前版本：`0.1.0`，形态 A（前后端自建镜像 `dootask/kudos:0.1.0`，目标镜像 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置防刷原子事务校验、奖品图片白名单上传、60 秒一次性短链、DooTask 群卡片同步/角标同步与预压缩 `.br`/`.gz` 静态 SPA 托管。
  - **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 + Radix UI + 动态懒加载 `xlsx`（SheetJS 双工作表 `.xlsx` 导出经 `POST /api/exports` 换取 60s 短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/kudos/'`
2. `0.1.0/nginx.conf`：`location /apps/kudos/ { proxy_pass http://kudos:3000/; }`（前缀剥离，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/kudos/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/kudos/api/*`，静态资源经 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`）。

## 鉴权、防刷事务与安全边界
- 所有内部 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）必须校验 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`。
- **发赞赏防刷（SQLite `BEGIN IMMEDIATE` 原子事务）**：
  - 严禁给自己发赞赏或给包含自己的赞赏贴附赠加赞积分，一律返回 `HTTP 400`（`code: "SELF_KUDOS_FORBIDDEN"`）。
  - 单次多接收人按 `pointsEach * recipients.length` 扣除发起人当月可赠予额度；超额返回 `HTTP 409`（`code: "ALLOWANCE_EXCEEDED"`）。
  - 每月可赠予额度按 `YYYY-MM` 独立计账，次月自动重置不累计；已获积分余额永久累计用于福利兑换。
- **福利兑换原子事务（SQLite `BEGIN IMMEDIATE`）**：
  - 校验库存不足返回 `HTTP 409`（`code: "OUT_OF_STOCK"`），校验余额不足返回 `HTTP 409`（`code: "INSUFFICIENT_POINTS"`）。
  - 行政/HR 驳回或员工取消待核销兑换单时，原子退还已扣积分与奖品库存，并写入 `redemption_refunded` 账本流水。
- **图片上传防 XSS 与短链**：奖品图片仅允许 `.jpg/.jpeg/.png/.webp` 且 ≤ 10MB，严格拦截 `.svg/.html` 与脚本伪装；图片与导出 `.xlsx` 统一经 `@plugin_kit.ShortLinkStore` 签发 60s 一次性密码学随机短链。
- **日期处理**：所有调用 `@plugin_kit.format_date_utc` 处必须严格传入**毫秒时间戳**（`Int64`）。

## UI 与宿主集成硬规则
- 通透无底边 `<header className="kd-header">`（28x28 `#84c56a` 图标盒），桌面 `>=768px` 全宽 `px-6`（禁止 `max-w-6xl mx-auto`），`header.bottom -> firstContent.top = 16px`；移动端一级页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden`。
- **全站严禁使用任何原始 Emoji 字符**：所有价值观徽章、福利奖品、互动反应按钮统一使用 Lucide 图标 + 语义配色，绝不出现豆腐块。
- 独立悬浮白卡片统一使用 `.kd-card-hover`（保持纯白底 `var(--block)` + 柔和浮影 + 1px `#84c56a` 内描边，深色适配）。
- 零原生 `<select>`，统一使用 `src/frontend/src/components/ui/AppSelect.tsx`（Radix Select + `Portal` + `overlayCollisionPadding()`），筛选胶囊严禁定宽包裹（自适应 `max-w-[180px]` + `gap-2`）。
- 原生 `selectUsers` 选人/选群（`includeGroups: true, onlyGroups: true`）+ `fetchUsers` 真实圆形头像；抽屉/弹窗退场动画冻结内容快照防抖动；切 Tab/筛选静默刷新无骨架屏闪烁。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/kudos:0.1.0 -f src/Dockerfile src`
