# api-lab · 项目开发指引

## 定位与技术栈
- **应用**：`api-lab`（接口调试 / API Lab），面向研发与联调团队的 API 资产管理、受控调试与静态 Mock 工作台。
- **布局**：扁平 A 型插件结构（`config.yml` + `logo.svg` + `README*.md` + `.build.yml` + `0.1.0/` + `src/`）。
- **后端**：Go 1.25（`CGO_ENABLED=0` + `net/http` + `modernc.org/sqlite` WAL + `go.yaml.in/yaml/v3` + `github.com/dootask/tools/server/go`），监听 `:3000`，同时托管 `/api/*`、`/mock/{namespace}/*` 与 `.br`/`.gz` 预压缩静态 SPA。
- **前端**：React 19 + Vite（`base: '/apps/api-lab/'`）+ Tailwind v4 + Radix UI + `@dootask/tools@^3.3.0`。

## 安全红线（不可违背）
1. **个人敏感值零落库**：服务端绝不设立个人敏感值表；`env_schemas` 对敏感变量仅存键名声明（`publicValue` 恒为空）；所有请求保存、示例保存、导出、历史与审计日志写入前必须经 `internal/redact` 强制脱敏。
2. **环境隔离**：前端个人临时值按 `envId` 严格存在纯内存 `Map` 中（不写 `localStorage`/`sessionStorage`），切换环境绝不串值；清空历史同步清空内存敏感值。
3. **默认浏览器直连 + 白名单受控转发**：默认浏览器 `fetch` + `AbortController` 直连，CORS 拒绝时清晰解释原因并停止，不自动走代理；仅当管理员显式为登记基址开启 `server_forward_enabled` 时允许 `POST /api/forward`，且严格校验 scheme/host/port 匹配、禁 3xx 重定向、禁未登记内网/元数据 IP、授权头零落盘。
4. **静态 Mock 安全**：精确静态路径严格优先于变量模板路径；`paused`/`expired` 立即返回 `410 Gone`；仅返回安全数据类型（禁 `text/html`）；不记录请求体与敏感请求头；不做真实流量转发。
5. **导入安全**：OpenAPI 严禁远程 `$ref`；Postman 严禁执行任何 pre-request/test 脚本并显式输出跳过清单。
6. **JSON 切片非空**：所有 Go JSON 响应切片必须初始化为非 nil 空切片 `make([]T, 0)`，严禁序列化出 `null`。

## 常用开发与验证命令
- 后端测试：`cd src/backend && go test -v ./...`
- 前端类型检查与单测：`cd src/frontend && npx tsc --noEmit && pnpm test && pnpm build`
- 本地构建镜像：`/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/api-lab 0.1.0`
- 严禁触碰 `../dootask` 的 `./cmd`，严禁未经确认 `git push` 或打 tag，严禁在无 `docker-compose.yml` 目录运行 `docker compose up`。
