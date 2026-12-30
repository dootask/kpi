# 表单与问卷（Forms）— DooTask 插件

可视化表单与问卷收集系统，支持 18 种题型设计器与渲染器、内置模板、条件显示逻辑、多页 `page_break` 跳转规则、选项名额事务性防超卖、填报回执编号、对外免登录公开填写与二维码、`?embed=1` 透明 iframe 嵌入、实时统计看板、SheetJS 真 Excel（`.xlsx`）导出以及回复联动 DooTask 群组与任务。appid `forms`，**MoonBit 1.0 Native 单二进制后端 + React 19 Vite 7 SPA 前端**（`gcr.io/distroless/cc-debian12`，镜像体积 ≤ 35 MB），遵循 DooTask 应用协议 v2（主程序 `>= 1.11.0`，`@dootask/tools` 3.x）。

## 本地参考：先读本地，别联网

查 DooTask API / 约定 / 主程序行为时优先读本机源码，**别上网搜 DooTask**：

| 代表词 | 用途 | 本机本地路径 | 在线仓库（clone 源） |
| --- | --- | --- | --- |
| `ref:dootask` | 主程序源码（含 `docs/microapp-window/contract.md`） | `/home/coder/workspaces/dootask` | `kuaifan/dootask`（公开） |
| `ref:tools` | `@dootask/tools` 3.x 前端库 + Go/Node/Python SDK | `/home/coder/workspaces/dootask-tools` | `dootask/tools`（公开） |
| `ref:appstore-docs` | 官方插件开发文档 `apps/_/README_CN.md` | `/home/coder/workspaces/dootask-appstore/appstore/apps/_/README_CN.md` | `dootask/appstore`（私有） |
| `ref:bookings` | 同栈标杆·MoonBit 1.0 Native + React 19 Vite SPA | `/home/coder/workspaces/dootask-plugins/bookings` | — |
| `ref:kit` | 共享 MoonBit 插件底座 `plugin-kit` | `/home/coder/workspaces/dootask-plugins/_moonbit-kit` | — |

## 雷区（踩了就 404 / 鉴权失败 / 装不上）

- **basePath 与 nginx 剥前缀一致**：`src/frontend/vite.config.ts` 的 `base: '/apps/forms/'`，`0.4.0/nginx.conf` 使用 `proxy_pass http://forms:3000/;` 剥离 `/apps/forms/` 前缀；后端同时兼容 `/api/*` 与 `/apps/forms/api/*`（保障 `openapi.yaml` 直连容器调用），静态资源严格拦截缺失 `/assets/*` 返回 `404`，其余页面路由回退 SPA `index.html`。
- 容器监听 **3000**、不对外暴露端口；`0.4.0/docker-compose.yml` 保持与历史版本一致的卷名 `forms-data:/app/data`，并设置 `PORT=3000`、`DATA_DIR=/app/data`、`STATIC_DIR=/app/public`、`DOOTASK_SERVER=http://nginx`。
- **SQLite 原地兼容与事务防超卖**：数据库固定 `${DATA_DIR}/forms.db`（WAL + `foreign_keys = ON` + `busy_timeout = 5000`），表结构与 `0.3.2` 100% 一致（`forms` / `form_responses` / `sys_settings` / `user_unread_counts` / `uploaded_files` + 幂等 `receipt_code` 列），提交采用 `BEGIN IMMEDIATE` 事务实时校验总份数与选项名额上限防止并发超卖。
- **鉴权分离、安全上传与一次性短链**：
  - 除 `/api/health`、`/api/public/*`、`/api/downloads/*`、`/api/uploads/:id` 外，所有内部 `/api/*` 无有效 `Authorization: Bearer <dta_...>` 必返回 `HTTP 401`。
  - 上传文件落盘 `${DATA_DIR}/uploads/`，经 `plugin-kit` `validate_upload` 深度拦截 `.svg/.html/.js/.php/.exe` 及伪装脚本返回 `HTTP 400`。
  - Excel 导出由前端 SheetJS 生成 `.xlsx` Base64 提交 `POST /api/exports`（附件下载走 `POST /api/downloads/sign`），换取 60 秒一次性短链 `/apps/forms/api/downloads/:token`（二次 GET 必返回 `404`）。
- **UI 与主程序对齐**：`chrome: immersive`，`body` 透明，`html` 的 `color-scheme` 跟随主题，语言完全自动跟随主程序（`?lang=` + `getLanguage()` + `onLanguageChange()`，不放置手动语言切换按钮），仅使用 DooTask 主题 token（主题绿 `#84c56a`），0 个原生 `<select>`（全 Radix `AppSelect`），监听 `getCapsuleRect` / `onCapsuleChange` / `getSafeArea` / `onSafeAreaChange` / `onNativeBack`，绝不用 CSS `env(safe-area-inset-*)`。
- **历史版本目录只读**：严禁修改 `0.1.0/`、`0.2.0/`、`0.3.0/`、`0.3.1/`、`0.3.2/` 等已发布版本目录。
- **AI 助手集成**：变更后端接口或用户能力时同步维护当前版本的 `openapi.yaml` 与 `ai-kb/`。

## 命令

```bash
# 同步共享 MoonBit 底座
/home/coder/workspaces/dootask-plugins/_moonbit-kit/sync_kit.sh /home/coder/workspaces/dootask-plugins/forms

# 后端测试与发布构建（MoonBit 1.0 Native）
cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native
cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server

# 前端类型检查与构建（React 19 + Vite 7 + Tailwind v4）
cd src/frontend && pnpm install && npx tsc --noEmit && pnpm build

# Docker 多阶段构建（distroless 镜像 ≤ 35 MB）
docker build -t dootask/forms:0.4.0 -f src/Dockerfile src
```

## 目录

- `src/backend/`：100% MoonBit 1.0 Native 后端源码（`cmd/server/main.mbt`、`types.mbt`、`templates.mbt`、`validation.mbt`、`db.mbt`、`dootask.mbt`、`router.mbt`、`backend_test.mbt`）
- `src/frontend/`：React 19 + Vite 7 + Tailwind v4 SPA 前端源码
- `src/packages/`：同步自 `_moonbit-kit` 的 `plugin-kit` 与 `dootask-tools`
- `src/Dockerfile`：3 阶段多架构构建（前端 → MoonBit Native → `gcr.io/distroless/cc-debian12`）
- `0.4.0/`：当前版本目录（`config.yml` / `docker-compose.yml` / `nginx.conf` / `openapi.yaml` / `CHANGELOG*.md` / `ai-kb/`）
- `.build.yml`：构建配置
