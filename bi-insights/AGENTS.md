# bi-insights — DooTask 跨项目效能与负荷 BI 驾驶舱插件

**100% MoonBit 1.0 Native 单二进制后端 + React 19 Vite SPA 前端**（Tailwind v4 + Radix UI + SQLite WAL `${DATA_DIR}/bi-insights.db`），协议 v2，挂载路径 `/apps/bi-insights`，镜像基于 `gcr.io/distroless/cc-debian12`（目标体积 ≤ 35 MB）。

## 常用命令

- **MoonBit 后端测试（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- **MoonBit 后端发布编译（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- **前端类型检查与构建（`src/frontend/`）**：`npx tsc --noEmit && pnpm build`
- **同步共享底座**：`/home/coder/workspaces/dootask-plugins/_moonbit-kit/sync_kit.sh /home/coder/workspaces/dootask-plugins/bi-insights`
- **本地容器镜像**：`docker build -t dootask/bi-insights:0.1.0 -f src/Dockerfile src`

## 目录结构

- `config.yml`、`logo.svg`、`README*.md`、`.build.yml` — 顶层商店元数据（`categories: [project, data, productivity]`）
- `0.1.0/` — 真实版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`CHANGELOG*.md`、`ai-kb/`）
- `src/backend/` — 100% MoonBit 1.0 Native HTTP 服务、增量同步引擎、定时管理周报调度与 SQLite WAL 持久化（`cmd/server/main.mbt`、`types.mbt`、`domain.mbt`、`db.mbt`、`dootask.mbt`、`router.mbt`、`backend_test.mbt`）
- `src/frontend/` — React 19 + Vite 7 + Tailwind v4 + Radix UI SPA（`base: '/apps/bi-insights/'`，SheetJS 动态懒加载生成三工作表 `.xlsx`）
- `src/packages/` — 共享底座（`plugin-kit`、`dootask-tools`）
- `src/Dockerfile` — 3 阶段双架构构建（Stage 1 预压缩 `.br` q11 + `.gz` L9 -> Stage 2 MoonBit Native -> Stage 3 Distroless）

## 关键约定与安全红线

- **零假数据原则**：严禁构造虚假项目或虚拟任务数据；外部环境未连通主程序时优雅降级显示上次同步缓存或明确同步引导。
- **前缀与路由一致性**：`vite.config.ts` 设 `base: '/apps/bi-insights/'`；`0.1.0/nginx.conf` 剥离 `/apps/bi-insights/` 前缀；后端同时兼容 `/api/*` 与 `/apps/bi-insights/api/*`；静态资源经 `@plugin_kit.serve_static_with_headers` 零 CPU 协商 `.br`/`.gz` 并附带 `Vary: Accept-Encoding`。
- **鉴权与权限隔离**：除 `/api/health` 与 60 秒一次性 `/api/downloads/:token`（二次 GET 必返回 `404`）外，全部内部 `/api/*` 强制校验 `Authorization: Bearer <token>`（缺失或无效返回 `HTTP 401`）；普通成员仅可见 `project_access` 中有权限的项目，BI 管理员可见跨项目全局组合视图。
- **时间戳毫秒规范**：调用 `@plugin_kit.format_date_utc(ms)` 一律传毫秒 `Int64`，绝不传秒导致 `1970-01-21`。
- **UI 硬红线**：通透无底边 `<header>`（28×28 `#84c56a` 图标盒）、桌面全宽 `px-6`（禁止 `max-w-6xl mx-auto`）、`header.bottom -> firstContent.top = 16px`、移动端一级页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden`、0 个原生 `<select>`（统一 Radix `AppSelect`）、控件统一 `h-10 md:h-8`、SWR 静默刷新零闪烁、抽屉/弹窗退场内容冻结防抖动。
