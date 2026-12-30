# Planogram 插件开发指引

本仓库为 `planogram`（陈列巡店）独立插件仓库。

## 架构与边界
- **后端**：`src/backend`，Go 1.25，`CGO_ENABLED=0`，纯 Go SQLite（`modernc.org/sqlite`），标准库 `net/http`。
- **前端**：`src/frontend`，React 19 + Vite 7 + Tailwind CSS v4，构建产物打入镜像 `/app/public` 并预压缩 `.br` 与 `.gz`。
- **插件包**：`0.1.0/` 包含 `config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`ai-kb/{zh,en}`、`CHANGELOG*.md`。
- **明确边界**：不注册、不实现主程序全局搜索 `search:` 协议；不向任何外部云端图像识别服务上传照片；缺货只生成补货建议引用，不直接扣减仓库库存。

## 本地开发与验证
- 后端测试：`cd src/backend && go test -v ./...`
- 前端检查与构建：`cd src/frontend && pnpm typecheck && pnpm build`
- 遵循上级工作区 `../UI_GUIDELINES.md` 与 `../LOCAL_DEV.md` 全部规范。
