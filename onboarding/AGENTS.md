# onboarding — DooTask 员工入离职与转正流程中心插件

## 仓库定位
- 插件 ID：`onboarding`，当前版本：`0.1.0`，形态 A（前后端自建镜像 `dootask/onboarding:0.1.0`，目标镜像 ≤ 35 MB）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置定时试用期/逾期提醒巡检、附件安全白名单上传、60 秒一次性短链与预压缩 `.br`/`.gz` 静态 SPA 托管。
  - **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 + Radix UI + 动态懒加载 `xlsx`（SheetJS 双工作表 `.xlsx` 导出经 `POST /api/exports` 换取 60s 短链）。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/onboarding/'`
2. `0.1.0/nginx.conf`：`location /apps/onboarding/ { proxy_pass http://onboarding:3000/; }`（前缀剥离，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/onboarding/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/onboarding/api/*`，静态资源经 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`）。

## 鉴权、业务门禁与安全边界
- 所有内部 `/api/*`（除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`）必须校验 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`。
- **离职/办结强制门禁**：`POST /api/processes/:id/complete` 在存在任一未完成且 `mandatory = true` 的清单项时，必须返回 `HTTP 409`（`code: "MANDATORY_ITEMS_PENDING"`），附带 `pendingMandatoryItems` 明细。
- **角色权限隔离**：模板管理与流程发起/删除仅限管理员/HR；员工本人不可越权签收 IT/HR/主管负责的强制回收项，不可提交主管转正审批结论；无关成员不可访问他人档案（`HTTP 403`）。
- **附件防 XSS 与短链**：仅允许 `.jpg/.jpeg/.png/.webp/.pdf` 且 ≤ 10MB，严格拦截 `.svg/.html` 与伪装脚本内容；预览/下载统一经 `@plugin_kit.ShortLinkStore` 签发 60s 一次性短链。
- **日期处理**：所有调用 `@plugin_kit.format_date_utc` 处必须严格传入**毫秒时间戳**（`Int64`）。
- **后台服务令牌**：`0.1.0/config.yml` 配置 `service_permissions` 供后台定时试用期到期提醒与逾期清单催办使用 `dts_` 服务令牌推送卡片。

## UI 与宿主集成硬规则
- 通透无底边 `<header className="ob-header">`（28x28 `#84c56a` 图标盒），桌面 `>=768px` 全宽 `px-6`（禁止 `max-w-6xl mx-auto`），`header.bottom -> firstContent.top = 16px`；移动端一级页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden`。
- 零原生 `<select>`，统一使用 `src/frontend/src/components/ui/AppSelect.tsx`（Radix Select + `Portal` + `overlayCollisionPadding()`），控件统一 `h-10 md:h-8`。
- 原生 `selectUsers` 选人/选群（`includeGroups: true, onlyGroups: true`）+ `fetchUsers` 真实圆形头像 + `whitespace-nowrap shrink-0`；`addTask` 纯文本经 `plainTextToTaskHtml` 转安全 HTML `<p>` 段落；抽屉退场动画冻结内容快照防抖动。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/onboarding:0.1.0 -f src/Dockerfile src`
