# Localization (`l10n`) — DooTask Plugin

多语翻译 / 软件本地化工作台。appid `l10n`，Go 1.25 + React 19 + Vite + Tailwind v4 单镜像全栈，遵循 DooTask 应用协议 v2（主程序 `>= 1.11.0`，`@dootask/tools` 3.x）。

## 本地参考：先读本地，别联网

| 代表词 | 用途 | 本机本地路径 | 在线仓库（clone 源） |
| --- | --- | --- | --- |
| `ref:dootask` | 主程序源码（含 `tokens.css` / `base.css` / `host.ts`） | `/home/coder/workspaces/dootask` | `kuaifan/dootask` |
| `ref:tools` | `@dootask/tools` 3.x 前端库 + Go SDK | `/home/coder/workspaces/dootask-tools` | `dootask/tools` |
| `ref:content-cal` | 扁平 A 型目录与全套部署样板 | `/home/coder/workspaces/dootask-plugins/content-cal` | — |
| `ref:bookmarks` | Go 1.25 + SQLite + 预压缩 SPA 样板 | `/home/coder/workspaces/dootask-plugins/bookmarks` | — |

## 关键架构约定

- **basePath 四处一致**：`/apps/l10n/`（`src/frontend/vite.config.ts`、`0.1.0/nginx.conf`、`0.1.0/config.yml` `menu_items.url`、前端静态与 API 请求前缀）。
- **容器端口**：监听 `:3000`（不对外暴露端口），同时提供 `/api/*` 与预压缩静态 SPA（`.br` / `.gz`）；`0.1.0/nginx.conf` 反代 `http://l10n:3000/`。
- **鉴权与分语种 RBAC**：只信任 `Authorization: Bearer <dta_token>` 并经 Go SDK 反查 `users/info`；译员按 `project_members.allowed_locales` 强限制，未授权语言编辑与导出均返回 `403`。
- **多格式无损往返**：JSON 保留字面键与嵌套路径区别（RFC 6901 `/` 分隔与 `~0`/`~1` 转义）、YAML 用 `yaml.v3` Node AST 保留注释与格式、PO 保留注释与复数、XLIFF 1.2 禁止 XXE 并限制深度与体积；无改动导出与原文件字节完全一致。
- **AI 交付**：`0.1.0/openapi.yaml` 仅暴露只读与质检校验接口（不含发布/删除）；`0.1.0/ai-kb/` 提供中英双语知识库。
- **OEM 白标**：所有终端用户可见文案、报错、README、CHANGELOG 与 ai-kb 严禁出现特定宿主品牌名。

## 常用命令

```bash
cd src/backend && go test -v ./...
cd src/frontend && pnpm typecheck && pnpm build
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/l10n 0.1.0
```
