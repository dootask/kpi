# subscriptions — 订阅账单插件

## 仓库定位
- 插件 ID：`subscriptions`，当前版本：`0.1.0`，分类：`finance`, `ops`, `admin`，作者：`kuaifan`，镜像：`dootask/subscriptions:0.1.0`。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置幂等平滑迁移（`PRAGMA table_info` + 新表建表与演示回填）、固定成本与多部门分摊折算引擎、软件席位分配与闲置浪费估算、部门年度预算与超支预警、历史单价涨跌幅追踪、批量导入接口、周期到期推算、续费凭证安全校验（`upload_guard`）、60 秒一次性短链下载、30/7/1 天后台定时提醒扫描（`service_permissions` + 幂等去重日志）、菜单角标同步及预压缩静态 SPA 托管。
  - **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `lucide-react` + `sonner` + `xlsx`。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（独立拷贝至插件内）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && pnpm typecheck && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/subscriptions:0.1.0 -f src/Dockerfile src`

## 前缀与路由一致性
1. `src/frontend/vite.config.ts`：`base: '/apps/subscriptions/'`
2. `0.1.0/nginx.conf`：`location /apps/subscriptions/ { proxy_pass http://subscriptions:3000/; }`（剥离前缀，`client_max_body_size 32m`）
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/subscriptions/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：兼容 `/api/*` 与 `/apps/subscriptions/api/*`，静态资源通过 `@plugin_kit.serve_static_with_headers` 提供 `.br`/`.gz` 零 CPU 协商。

## 安全与 UI 硬规则
- 所有面向终端用户的 UI、报错、`config.yml`、`README*.md`、`CHANGELOG*.md`、`openapi.yaml`、`ai-kb/` 保持 OEM 白标中性文案（严禁出现特定宿主品牌词）。
- 严格遵守工作区根目录 `UI_GUIDELINES.md`：主程序 `tokens.css` 语义色与品牌绿、透明画布、双语热切换、无边框分层、禁卡片套卡片、右侧抽屉关闭按钮严格左置且退场冻结内容、`host-layout.ts` 胶囊联动防抖动、集中式返回栈 `back-intercept.ts`、`AppSelect` 条件哨兵、选人头像 `20×20` 共心对齐、iOS 日期补丁、分段 Tabs 同心圆角 `rounded-[12px] p-0.5` + `rounded-[10px]`、有明确后果操作走宿主 `dialog.confirm`、宽屏表格窄屏卡片。
