# gantt — DooTask 专业项目甘特图与资源排期插件

**100% MoonBit 1.0 Native 单二进制后端 + React 19 Vite SPA 前端**（Tailwind v4 + Radix UI + SQLite WAL `${DATA_DIR}/gantt.db`），协议 v2，挂载路径 `/apps/gantt`，镜像基于 `gcr.io/distroless/cc-debian12`（目标体积 ≤ 35 MB）。

## 常用命令

- **MoonBit 后端测试（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- **MoonBit 后端发布编译（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- **前端类型检查与构建（`src/frontend/`）**：`npx tsc --noEmit && pnpm build`
- **同步共享底座**：`/home/coder/workspaces/dootask-plugins/_moonbit-kit/sync_kit.sh /home/coder/workspaces/dootask-plugins/gantt`
- **本地容器镜像**：`docker build -t dootask/gantt:0.1.0 -f src/Dockerfile src`

## 目录结构

- `config.yml`、`logo.svg`、`README*.md`、`.build.yml` — 顶层商店元数据（`categories: [project, productivity]`）
- `0.1.0/` — 真实版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`CHANGELOG*.md`、`ai-kb/`）
- `src/backend/` — 100% MoonBit 1.0 Native HTTP 服务、甘特排期/冲突/依赖环检测/级联顺延/CPM/基线偏差算法、DooTask 同步与批量写回、SQLite WAL 持久化（`cmd/server/main.mbt`、`types.mbt`、`domain.mbt`、`db.mbt`、`dootask.mbt`、`router.mbt`、`backend_test.mbt`）
- `src/frontend/` — React 19 + Vite 7 + Tailwind v4 + Radix UI SPA（`base: '/apps/gantt/'`，SheetJS 动态懒加载生成双工作表 `.xlsx`）
- `src/packages/` — 共享底座（`plugin-kit`、`dootask-tools`）
- `src/Dockerfile` — 3 阶段双架构构建（Stage 1 预压缩 `.br` q11 + `.gz` L9 -> Stage 2 MoonBit Native -> Stage 3 Distroless）

## 关键约定与安全红线

- **零假数据原则**：严禁构造虚假项目或任务；外部未连通主程序时优雅降级显示本地缓存或引导提示。
- **前缀与路由一致性**：`vite.config.ts` 设 `base: '/apps/gantt/'`；`0.1.0/nginx.conf` 剥离 `/apps/gantt/` 前缀；后端同时兼容 `/api/*` 与 `/apps/gantt/api/*`；静态资源经 `@plugin_kit.serve_static_with_headers` 零 CPU 协商 `.br`/`.gz` 并附带 `Vary: Accept-Encoding`。
- **鉴权与隐私隔离**：除 `/api/health`、60 秒一次性 `/api/downloads/:token`（二次 GET 返回 `404`）与 `/api/public/shares/:token`（仅公开选定项目的脱敏排期数据、支持密码与过期校验）外，全部内部 `/api/*` 强制校验 `Authorization: Bearer <token>`（缺失或无效返回 `HTTP 401`）。
- **依赖防环与批量写回**：新增依赖前强制有向图 DFS 环检测，成环返回 `HTTP 409`（`code: "CYCLE_DETECTED"`）；批量写回调用 DooTask `api/project/task/update` 参数 `{ task_id, times: ["YYYY-MM-DD HH:mm", "YYYY-MM-DD HH:mm"] }`。
- **时间戳毫秒规范**：调用 `@plugin_kit.format_date_utc(ms)` 一律传毫秒 `Int64`，绝不传秒导致 `1970-01-21`。
- **UI 硬红线**：通透无底边 `<header>`（28×28 `#84c56a` 图标盒）、桌面全宽 `px-6`（禁止 `max-w-6xl`）、`header.bottom -> firstContent.top = 16px`、移动端 390×844 顶栏隐藏次要按钮、0 原生 `<select>`（统一 Radix `AppSelect`，筛选胶囊严禁定宽包裹，用自适应 `max-w-[180px] + gap-2`）、0 原始 Emoji（全用 Lucide 图标）、`:root { --block-hover: #f7f8fa; }`、卡片使用 `.gt-card-hover`、`?embed=1` 强制 `html.gt-embed { color-scheme: normal !important; background-color: transparent !important; }`、抽屉/弹窗退场冻结、切 Tab/筛选静默刷新无闪烁。
