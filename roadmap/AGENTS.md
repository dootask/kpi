# roadmap — 需求反馈插件

## 仓库定位
- 插件 ID：`roadmap`，当前版本：`0.1.0`，扁平 A 型目录结构（镜像 `dootask/roadmap:0.1.0`）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit`），内置需求反馈池、防刷票投票去重（`UNIQUE(item_id, voter_key)`）、完整 5 状态评审流转、重复需求归并（自动转移去重票数）、批量更新、版本更新日志（Changelog）、需求上线自动推送通知（降级容错不阻塞状态变更）、免登录公开门户严格脱敏与预压缩 `.br`/`.gz` SPA 静态托管。
  - **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `lucide-react` + `qrcode`（动态按需加载），遵循无边框色块分层设计与双模式主题。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。

## 常用命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 后端发布编译：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/roadmap:0.1.0 -f src/Dockerfile src`

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/roadmap/'`
2. `0.1.0/nginx.conf`：`location /apps/roadmap/ { proxy_pass http://roadmap:3000/; }`
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/roadmap/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：兼容 `/api/*` 与 `/apps/roadmap/api/*`，公开门户路径为 `/apps/roadmap/p/:slug` 与 `/apps/roadmap/public`（由 SPA fallback 托管，缺失 `/assets/*` 返回 `404`）。

## 数据安全与 UI 规范
- 所有内部 `/api/*`（除 `/api/health` 与 `/api/public/*`）必须校验 `Authorization: Bearer <token>`；公开门户 API 严格过滤 `is_internal_note = 1` 内部备注、提报人邮箱及已归并条目。
- 面向终端用户的全部文案、报错、README、CHANGELOG、ai-kb 严禁出现特定宿主品牌词（严格白标中性表述）。
- 严格遵循上级 `UI_GUIDELINES.md`：无边框色块、品牌绿交互体系、顶栏避让宿主胶囊、抽屉关闭按钮左置且退场内容冻结、选人 `20px` 头像中心对齐、`AppSelect` 条件空串哨兵、`addTask` HTML 转义 `<p>` 段落、`?embed=1` 透明画布与 `dootask:roadmap:resize` 高度同步。
