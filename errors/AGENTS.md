# Error Tracking (`errors`) — Plugin Engineering Guide

异常追踪工作台。appid `errors`，Go 1.25 + React 19 + Vite + Tailwind v4 单镜像全栈，遵循应用协议 v2（主程序 `>= 1.11.0`，`@dootask/tools` 3.x）。

## 本地参考：先读本地，别联网

| 代表词 | 用途 | 本机本地路径 |
| --- | --- | --- |
| `ref:dootask` | 主程序源码（含 `tokens.css` / `base.css` / `host.ts`） | `/home/coder/workspaces/dootask` |
| `ref:tools` | `@dootask/tools` 3.x 前端库 + Go SDK | `/home/coder/workspaces/dootask-tools` |
| `ref:l10n` | 同批次 Go 1.25 + Vite 扁平布局样板 | `/home/coder/workspaces/dootask-plugins/l10n` |
| `ref:ui-guidelines` | 工作区 UI 视觉与交互总规范 | `/home/coder/workspaces/dootask-plugins/UI_GUIDELINES.md` |

## 关键架构约定

- **basePath 四处一致**：`/apps/errors/`（`src/frontend/vite.config.ts`、`0.1.0/nginx.conf`、`0.1.0/config.yml` `menu_items.url`、前端 API 与静态资源前缀）。
- **容器端口**：Go 服务监听 `:3000`（不对外暴露端口），同时提供 `/api/*`、独立入站上报 `/ingest/v1/events` 与预压缩静态 SPA（`.br` / `.gz`）；`0.1.0/nginx.conf` 反代 `http://errors:3000/`。
- **鉴权与安全边界**：
  - 管理接口 `/api/*` 严格信任 `Authorization: Bearer <dta_token>` 并经 Go SDK 反查 `users/info`。
  - 入站上报 `/ingest/v1/events` 独立校验项目 Ingest Key（仅存 SHA-256 哈希）、Origin 白名单、64KB 大小上限（413）与日配额（429），只写不读。
  - 入库前强脱敏（`internal/redact`）：彻底丢弃请求体、查询串、Cookie、敏感头及 Bearer/JWT/密码键值，DB/API/原始模式/CSV 均绝不留存敏感值。
- **核心算法约束**：
  - 回归判定严格按 `releases.deploy_seq` 整数序号比较，绝不按版本字符串字典序比较。
  - 计数（`hourly_counts` + `issues.event_count`）与样本（`event_samples`）分离，清理样本绝不影响趋势与总计数。
  - SourceMap v3 仅支持手动上传离线解析（`internal/sourcemap`），严禁联网拉取。
- **AI 交付**：`0.1.0/openapi.yaml` 仅暴露只读脱敏接口；`0.1.0/ai-kb/` 提供中英双语知识库。
- **OEM 白标**：所有终端用户可见文案、报错、README、CHANGELOG 与 ai-kb 严禁出现特定宿主品牌词。

## 常用命令

```bash
cd src/backend && go test -v ./...
cd src/frontend && pnpm typecheck && pnpm build
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/errors 0.1.0
```
