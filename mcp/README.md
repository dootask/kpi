# MCP 远程服务器插件

本仓库提供一套可部署在 DooTask 插件平台上的 MCP（Model Context Protocol）服务端及配套说明页，便于远程客户端（如 Claude Code、Cursor、VS Code、Claude Desktop、Codex 等）访问工作区工具集。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="MCP 服务界面预览" src="docs/preview.webp">
</picture>

- **MCP 服务端**：直接由 [`doo` CLI](https://github.com/dootask/tools) 内置的 `doo mcp` 提供（基于官方 Go MCP SDK），默认暴露 **17 个读写分离聚合工具**（9 个可选模块，含已安装应用调用），支持 `?modules=...` 按模块裁剪，把客户端携带的 DooTask 个人访问令牌（`dtp_` 开头）通过 `Authorization: Bearer` 透传调用工作区接口。
- `guide/`：基于 Vite + React 的「MCP 指南」前端页面，引导用户在 DooTask「设置 → 访问令牌」创建令牌、按需勾选功能模块，并一键复制各客户端配置（跟随 DooTask 主题、语言）。
- `dootask-plugin/`：插件打包配置（元数据、Nginx 反向代理配置、Docker Compose 示例）。
- `Dockerfile`：多阶段构建脚本，构建 `guide/dist` 并拉取 `doo` 二进制，产出极简 Alpine 镜像。

## 目录结构

```
.
├── Dockerfile                 # 构建远程服务镜像（Alpine + doo + guide/dist）
├── guide/                     # 7001 端口的前端说明页
├── dootask-plugin/            # 插件打包与发布配置
└── README.md
```

## 运行参数

容器默认启动命令：

```bash
doo mcp --server http://nginx --port 7000 --health-port 7001 --guide-dir /app/guide/dist
```

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `--server` | `http://nginx` | 插件容器内指向 DooTask 工作区 API 的地址。 |
| `--port` | `7000` | MCP HTTP/SSE 监听端口，由平台转发为 `/apps/mcp_server/mcp`、`/apps/mcp_server/sse`。 |
| `--health-port` | `7001` | 指南页与健康检查（`/healthz`）端口。 |
| `--guide-dir` | `/app/guide/dist` | 指南页静态资源目录。 |

## 本地开发流程

1. 安装并构建指南页：
   ```bash
   npm install --prefix guide
   npm run build --prefix guide
   ```
2. 本地启动 `doo mcp`：
   ```bash
   doo mcp --server http://127.0.0.1:2222 --port 7000 --health-port 7001 --guide-dir ./guide/dist
   ```
   - MCP Endpoint: `http://localhost:7000/mcp`（可选 `?modules=task,project,search`）
   - SSE Endpoint: `http://localhost:7000/sse`
   - 指南页面 / 健康检查: `http://localhost:7001/`

客户端需在请求头中携带 DooTask「设置 → 访问令牌」创建的个人访问令牌（DooTask 1.12.0+）：

```
Authorization: Bearer dtp_xxx
```

不支持自定义请求头的客户端可在地址上附加 `?token=dtp_xxx`。

## 构建与运行镜像

```bash
docker build -t dootask/mcp:latest .
# 如需锁定 doo 版本：
docker build --build-arg DOO_VERSION=v3.5.0 -t dootask/mcp:latest .
```

部署到插件平台后，Nginx 按以下方式转发：

- `/apps/mcp_server/mcp` → 容器 7000 端口
- `/apps/mcp_server/sse` → 容器 7000 端口
- `/apps/mcp_server/`    → 容器 7001 端口

## 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev --prefix guide` | 开发模式启动指南页 |
| `npm run build --prefix guide` | 构建指南页，输出至 `guide/dist/` |

---

## 关于 DooTask

本插件为开源项目协作与即时通讯平台 **[DooTask](https://github.com/kuaifan/dootask)** 的官方生态应用，安装 DooTask 后即可在应用商店一键启用。

- 主程序源码：[https://github.com/kuaifan/dootask](https://github.com/kuaifan/dootask)
- 官方网站：[https://www.dootask.com](https://www.dootask.com)
