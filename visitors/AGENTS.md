# visitors — 访客登记插件开发指引

## 仓库定位
- 插件 ID：`visitors`，版本：`0.1.0`，分类：`admin`, `customer`，形态 A（前后端自建镜像 `dootask/visitors:0.1.0`）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 `${DATA_DIR}/visitors.db` + `dootask/tools` + `dootask/plugin_kit`），提供预压缩 `.br`/`.gz` 静态 SPA 托管、幂等 SQLite Schema 迁移（`PRAGMA table_info` + `ALTER TABLE ADD COLUMN`）、密码学随机通行码与通行令牌、团体随行人员与临时停车位防冲突管理、后台定时超时未签出幂等巡检提醒、免登录公开预约与前台 Kiosk 终端接口、来访统计聚合、四处黑名单强拦截与拦截日志及 HTML5 手写 NDA 签名留档。
  - **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 + `radix-ui` + `qrcode` + `jsqr` + `xlsx`。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（独立拷贝，严禁修改工作区根目录 `_moonbit-kit/`）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/visitors/'`
2. `0.1.0/nginx.conf`：`location /apps/visitors/ { proxy_pass http://visitors:3000/; }`
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/visitors/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容 `/api/*` 与 `/apps/visitors/api/*`；SPA 路由支持 `/public/register`、`/public/kiosk` 与 `/public/pass/:token`（静态 `/assets/*` 缺失返回 404）。

## 安全、鉴权与白标红线
- 除 `/api/health` 与公开/Kiosk 端点 `/api/public/*` 外，所有 `/api/*` 强制校验 `Authorization: Bearer <token>`，缺失或无效返回 `HTTP 401`。
- 公开端点严格隐私隔离：不返回被访人邮箱、内部密钥或黑名单规则明细。
- 通行码与通行令牌统一使用 `@plugin_kit.random_bytes` / `@plugin_kit.random_hex` 生成。
- 面向终端用户的全部文案、报错、配置说明、胸牌打印模板、Kiosk 界面、README、CHANGELOG、AI 知识库与保密协议正文严禁出现特定宿主品牌词，统一使用「系统」「工作台」「组织架构」「本公司」等中性词。

## UI 规范要点
- 严格遵循 `../UI_GUIDELINES.md`：主程序语义 Token 与品牌绿、透明画布、无边框色块分层、禁卡片套卡片、右侧抽屉关闭按钮严格左置、退场冻结内容防闪烁、`host-layout.ts` 动态胶囊对齐与背景防抖动锁、集中式返回栈 `back-intercept.ts`、`AppSelect` 条件哨兵、选人 20×20 头像共心对齐、分段 Tabs `rounded-[12px] p-0.5` + `rounded-[10px]`、胸牌专属 `@media print` 样式、公开页完全遵循 §7 `iframe` 嵌入契约。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && pnpm typecheck && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/visitors:0.1.0 -f src/Dockerfile src`
