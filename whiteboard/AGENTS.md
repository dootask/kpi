# 无限白板（Whiteboard）— DooTask 插件

面向团队头脑风暴、架构设计、流程图绘制与多人实时协同的无限白板插件。appid `whiteboard`，Go 1.25 纯 Go 单二进制后端（`modernc.org/sqlite` WAL + `coder/websocket` 房间广播）+ React 19 / Vite / Tailwind v4 / `@excalidraw/excalidraw` 前端，遵循应用协议 v2（主程序 `>= 1.11.0`，`@dootask/tools` 3.x）。

## 本地参考：先读本地，别联网

查 DooTask API / 约定 / 主程序行为时优先读本机源码，**别上网搜 DooTask**。

| 代表词 | 用途 | 本机本地路径 | 在线仓库（clone 源） |
| --- | --- | --- | --- |
| `ref:dootask` | 主程序源码（含 `docs/microapp-window/contract.md`） | `/home/coder/workspaces/dootask` | `kuaifan/dootask`（公开） |
| `ref:tools` | `@dootask/tools` 3.x 前端库 + Go/Node/Python SDK | `/home/coder/workspaces/dootask-tools` | `dootask/tools`（公开） |
| `ref:asset-hub` | Go 1.25 + SQLite 单二进制样板 | `/home/coder/workspaces/dootask-plugins/asset-hub` | `dootask/asset-hub`（公开） |
| `ref:academy` | 协议 v2 配置、预压缩静态资源、抽屉/返回栈标杆 | `/home/coder/workspaces/dootask-plugins/academy` | `dootask/academy`（公开） |
| `ref:forms` | 双 Tab 分享弹窗与公开 `iframe` 嵌入标杆 | `/home/coder/workspaces/dootask-plugins/forms` | `dootask/forms`（公开） |

## 雷区（踩了就 404 / 鉴权失败 / 装不上）

- **basePath 四处必须一致**：全部围绕 `/apps/whiteboard/` —— `src/frontend/vite.config.ts` 的 `base`、`0.1.0/nginx.conf` 的 `location`、`0.1.0/config.yml` 的 `menu_items.url`、前端路由与 API/WS 路径。
- 容器监听 **3000**、不对外暴露端口；`0.1.0/nginx.conf` 须完整配置 `Upgrade` / `Connection` 与长超时，反代到 `http://whiteboard:3000/`。
- **鉴权只用应用令牌（`dta_`）**：前端通过 `await getAppToken()` 放入 `Authorization: Bearer <token>`（WebSocket 连接在握手后首个 `auth` 消息中发送 token 或通过子协议/查询票据校验，后端统一调用 `github.com/dootask/tools/server/go` 的 `GetUserInfo()` 反查身份并缓存 60s，严禁信任 `x-user-id`）。
- **静态 SPA 预压缩**：Dockerfile 构建完前端后使用 Node zlib 对 `dist/` 预压缩生成 `.br`/`.gz`，Go 后端静态文件服务优先返回匹配 `Accept-Encoding` 的 `.br`/`.gz` 并附加 `Vary: Accept-Encoding`。
- **UI 规范与 OEM 白标中性文案**：严格遵循上级目录 `UI_GUIDELINES.md`；所有面向终端用户的界面文案、报错提示、README、CHANGELOG、OpenAPI 与 `ai-kb` 严禁出现特定宿主品牌词。

## 命令

```bash
# 后端单元测试
cd src/backend && go test ./...

# 前端类型检查与构建
cd src/frontend && npm install && npm run typecheck && npm run build

# 构建容器镜像（tag 必须等于版本号）
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/whiteboard 0.1.0

# 上传、安装与验证（本机串行加锁）
flock /tmp/dootask-local-deploy.lock bash -c '
  /home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/whiteboard 0.1.0 kuaifan &&
  doo app install community_kuaifan_whiteboard &&
  sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload
'
```

## 目录

`src/backend/` Go 后端；`src/frontend/` React + Excalidraw 前端；`src/Dockerfile` 多阶段构建；`0.1.0/` 版本目录（`config.yml`/`docker-compose.yml`/`nginx.conf`/`openapi.yaml`/`ai-kb/`/`CHANGELOG*.md`）；`.build.yml` 构建配置。
