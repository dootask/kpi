# academy — DooTask 企业培训、题库与在线考试插件

**100% MoonBit 1.0 Native 单二进制后端 + SQLite WAL + React 19 Vite SPA 前端**（Tailwind v4 + Radix UI），协议 v2，挂载路径 `/apps/academy`，镜像基于 `gcr.io/distroless/cc-debian12`（体积 <= 35 MB）。

## 常用命令

- **MoonBit 后端测试（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- **MoonBit 后端发布构建（`src/backend/`）**：`PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- **前端类型检查与构建（`src/frontend/`）**：`npx tsc --noEmit && pnpm build`
- **同步共享底座**：`/home/coder/workspaces/dootask-plugins/_moonbit-kit/sync_kit.sh /home/coder/workspaces/dootask-plugins/academy`
- **本地容器镜像**：`docker build -t dootask/academy:0.1.0 -f src/Dockerfile src`

## 目录结构

- `config.yml`、`logo.svg`、`README*.md`、`.build.yml` — 顶层商店与镜像元数据
- `0.1.0/` — 商店版本目录（`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`CHANGELOG*.md`、`ai-kb/`）
- `src/backend/` — 100% MoonBit 1.0 Native HTTP 服务与 SQLite WAL 持久化（`cmd/server/main.mbt`、`types.mbt`、`domain.mbt`、`db.mbt`、`dootask.mbt`、`router.mbt`、`backend_test.mbt`）
- `src/frontend/` — React 19 + Vite 7 + Tailwind v4 + Radix UI SPA 前端（`base: '/apps/academy/'`）
- `src/packages/` — 共享底座（`plugin-kit`、`dootask-tools`）
- `src/Dockerfile` — 3 阶段双架构构建（Stage 1 预压缩 `.br` q11 / `.gz` L9 -> Stage 2 MoonBit Native -> Stage 3 distroless）

## 关键约定与安全红线

- **路由与静态托管**：`nginx.conf` 剥离 `/apps/academy/`，后端兼容 `/api/*` 与 `/apps/academy/api/*`，静态资源通过 `@plugin_kit.serve_static_with_headers` 托管（零 CPU 协商 `.br`/`.gz` + `Vary: Accept-Encoding`，缺失 `/assets/*` 返回 404，SPA 路由含 `/cert/:code` 回退 `index.html`）。
- **鉴权与隐私隔离**：除 `/api/health`、`/api/downloads/:token`（60 秒一次性短链）与 `/api/public/certs/:code` 外，所有 `/api/*` 强制校验 `Authorization: Bearer <token>`（缺失/无效必返回 401）；公开验真页 `/api/public/certs/:code` 严格仅返回脱敏姓名、证书/课程/考试名称、颁发日期与有效状态。
- **防作弊与安全防护**：答题中不向客户端下发 `correctAnswer`/`explanation`；`after_deadline` 策略在截止前对非管理员隐藏分数与解析；课件上传经 `validate_upload` 白名单校验（拦截 `.svg`/`.html` 等 XSS 载体）；题库导入双层防 XSS 与 Excel 公式注入；证书防伪码与令牌均基于密码学随机源；`@plugin_kit.format_date_utc` 仅传毫秒时间戳。
- **UI 红线**：通透无底边 `.ac-header`（28x28 `#84c56a` 图标盒）、桌面 `px-6 pt-4` 全宽、移动端页签 `shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden`、全站零原生 `<select>`（统一 Radix `AppSelect`）、控件统一 `h-10 md:h-8`。
