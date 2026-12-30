# toolbox — 实用工具箱插件

**100% MoonBit 1.0 Native 单二进制后端 + SQLite WAL + React 19 Vite SPA 前端**（Tailwind v4 + Radix UI），协议 v2，挂载路径 `/apps/toolbox`，镜像基于 `gcr.io/distroless/cc-debian12`（体积 <= 35 MB）。

## 常用命令

- **MoonBit 后端测试（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- **MoonBit 后端发布构建（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- **前端类型检查与构建（`src/frontend/`）**：`npx tsc --noEmit && pnpm build`
- **同步共享底座**：`/home/coder/workspaces/dootask-plugins/_moonbit-kit/sync_kit.sh /home/coder/workspaces/dootask-plugins/toolbox`
- **本地容器镜像**：`docker build -t dootask/toolbox:0.1.0 -f src/Dockerfile src`

## 目录结构

- `config.yml`、`logo.svg`、`README*.md`、`.build.yml` — 顶层商店与镜像元数据
- `0.1.0/` — 商店版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`CHANGELOG*.md`、`ai-kb/`）
- `src/backend/` — 100% MoonBit 1.0 Native HTTP 服务与 SQLite WAL 持久化（`cmd/server/main.mbt`、`types.mbt`、`db.mbt`、`router.mbt`、`backend_test.mbt`）
- `src/frontend/` — React 19 + Vite 7 + Tailwind v4 + Radix UI SPA 前端（`base: '/apps/toolbox/'`）
- `src/packages/` — 共享底座（`plugin-kit`、`dootask-tools`）
- `src/Dockerfile` — 3 阶段双架构构建（Stage 1 预压缩 `.br` q11 / `.gz` L9 -> Stage 2 MoonBit Native -> Stage 3 distroless）

## 关键约定与安全红线

- **路由与静态托管**：`nginx.conf` 剥离 `/apps/toolbox/`，后端兼容 `/api/*` 与 `/apps/toolbox/api/*`，静态资源通过 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 404，SPA 路由含 `/s/:token` 回退 `index.html`）。
- **鉴权与隐私隔离**：除 `/api/health` 与 `/api/public/snippets/:token`（及 `/reveal`）外，所有 `/api/*` 强制校验 `Authorization: Bearer <token>`（缺失/无效必返回 401）；严禁信任前端自报 `x-user-id`。
- **片段过期与阅后即焚**：每次读取与后台定期清理自动拦截并清除已过期/已销毁片段；阅后即焚片段采用元数据预览 + 显式 `POST .../reveal` 单次消费，防止链接预取器误销毁；公开嵌入页支持 `?embed=1&hideHeader=1&theme=&lang=` 并通过 `postMessage({ type: 'dootask:toolbox:resize', height })` 自动上报高度。
- **UI 红线**：严格遵循工作区 `UI_GUIDELINES.md`，透明顶栏 + 胶囊联动 + 抽屉左置关闭按钮 + 退场快照冻结 + 统一 `AppSelect` + OEM 白标中性文案。
