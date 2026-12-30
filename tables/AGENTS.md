# tables — DooTask 多维表格插件（MoonBit Native + React）

MoonBit 1.0 Native 单二进制后端（`moonbitlang/async` + `moonbit-community/sqlite3` WAL + `dootask/tools` + `dootask/formula`）+ React 19 / Vite / Tailwind v4 / TanStack Table SPA 前端（加载同构 MoonBit Wasm-GC/JS 公式引擎），协议 v2，挂载路径 `/apps/tables`。

## 目录结构

- `config.yml`、`logo.svg`、`README*.md` — 顶层商店元数据
- `0.1.0/` — A 型真实版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`ai-kb/`、`CHANGELOG*.md`）
- `src/packages/` — 随容器构建打包的 MoonBit 依赖（`dootask-tools`、`dootask-formula`）
- `src/backend/` — MoonBit Native 后端（HTTP Server + SQLite WAL + SSE + 静态文件托管）
- `src/frontend/` — React 19 + Vite + Tailwind v4 前端（`base: '/apps/tables/'`）
- `src/Dockerfile` — 多阶段双架构（`linux/amd64,linux/arm64`）构建，基于 `gcr.io/distroless/cc-debian12`

## 常用命令

- 后端测试：`PATH="$HOME/.moon/bin:$PATH" moon test --target native`（在 `src/backend/`）
- 后端构建：`PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`（在 `src/backend/`）
- 前端检查与构建：`pnpm tsc --noEmit && pnpm build`（在 `src/frontend/`）
- 本地镜像：`bash /home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh . 0.1.0`
- 本机上架：`bash /home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh . 0.1.0 kuaifan`

## 关键约定

- **路径剥离一致**：`nginx.conf` 使用 `proxy_pass http://tables:3000/;` 剥掉 `/apps/tables/` 前缀；前端 Vite `base: '/apps/tables/'`；后端统一响应 `/api/*`、`/assets/*` 与 SPA fallback，使浏览器请求与 `doo app call`（直连 `tables:3000/api/*`）完全一致。
- **鉴权**：仅认 `Authorization: Bearer <dta_...>`，后端通过 `dootask/tools/server` 调 `http://nginx/api/users/info` 反查身份（带短缓存 + 头像归一化），绝不信任前端自报 `x-user-id`；开发/单测模式可通过 `DEV_BYPASS_AUTH` 控制（生产镜像禁止开启）。
- **视觉对齐**：严格遵循 `ui-alignment.md` 与 `contracts`/`helpdesk` 最新视觉规范——通透无底色/无底边框顶栏（`28×28` 绿底图标盒 + 灰底白激活分段胶囊轨 + 主题绿胶囊主按钮）、0 原生 `<select>`（统一 Radix `AppSelect`）、抽屉/弹窗进出场过渡动画、移动端卡片视图与胶囊/安全区避让。
- **真 `.xlsx` 导出**：前端生成 `.xlsx` 后经 `POST /api/exports` 上传换取 60 秒一次性短链 `GET /api/exports/:token` 交由宿主 `download()` 下载（脱离宿主则直接触发浏览器下载），确保 Web / Electron / App 四端均可靠。
