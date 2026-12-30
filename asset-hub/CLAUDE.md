# CLAUDE.md

本文件为 Claude Code (claude.ai/code) 在本仓库中工作时提供指导。

## 项目概览

Asset Hub 是 DooTask 的资产管理插件，提供资产与耗材的全生命周期管理能力（系统管理、资产管理、耗材管理、审批流程等）。

**技术栈：**
- **后端：** Go 单二进制（`cmd/asset-hub` + `internal/`），纯 Go SQLite（`modernc.org/sqlite`）、`excelize/v2` Excel 导入导出、内置定时调度器（`robfig/cron/v3`）与静态资源 `.br`/`.gz` 协商服务
- **前端：** React 19 + TypeScript + Vite SPA + Tailwind CSS v4 + Radix UI / shadcn/ui + TanStack Table
- **数据库：** SQLite（WAL + `busy_timeout=5000` + `foreign_keys=ON`），默认路径 `/app/data/asset-hub.db`
- **宿主集成：** 通过 `@dootask/tools` 与 DooTask 通信

**目录结构：**
- `cmd/asset-hub/` - Go 单二进制服务入口
- `internal/` - Go 后端核心模块（`config`、`db`、`model`、`repo`、`auth`、`dootask`、`service`、`xlsx`、`scheduler`、`static`、`httpapi`）
- `web/` - Vite SPA 前端（`src/` 页面、`components/`、`lib/`、`messages/` 中英文词典）
- `dootask-plugin/` - DooTask 插件配置与元数据（不含业务逻辑）
- `docs/` - 设计规范与预览图

## 常用命令

Go 后端（仓库根目录）：

```bash
go test -race ./...              # 运行 Go 单元测试（覆盖迁移、401/403 鉴权、核心业务、Excel、静态头）
go build ./cmd/asset-hub         # 编译单二进制后端
```

Vite 前端（`web/` 目录下）：

```bash
pnpm install                     # 安装依赖
pnpm dev                         # 启动前端开发服务器（代理 /apps/asset-hub/api 到后端）
pnpm typecheck                   # TypeScript 类型检查（tsc --noEmit）
pnpm build                       # 生产构建并自动生成 .br/.gz 预压缩产物
```

安装 shadcn/ui 组件：
```bash
pnpm dlx shadcn@latest add <component>
```

## 架构

### URL 前缀约束

- 页面：`/apps/asset-hub/{locale}/...`（locale 支持 `zh`、`en`）
- API：同时兼容 `/apps/asset-hub/api/...` 与 `/api/...`

### 路由结构

- 前端 `web/src/App.tsx` + `web/src/pages/` - React Router 国际化页面
  - `/` - 首页仪表盘
  - `/assets/list` - 资产列表
  - `/assets/:id` - 资产详情（含操作时间线）
  - `/assets/import-export` - 资产导入/导出
  - `/consumables/...` - 耗材管理
  - `/system/...` - 系统管理（公司、角色、审批配置、告警、备份、报表）
- 后端 `internal/httpapi/` - Go HTTP API 路由
  - `/api/health` - 健康检查（公开）
  - `/api/me` - 当前登录用户与权限（需 Bearer Token）
  - `/api/assets/...` - 资产 CRUD、分类、盘点、借用、导入/导出
  - `/api/consumables/...` - 耗材 CRUD、分类、操作、告警、盘点、导入/导出
  - `/api/approvals/...` - 审批流程与导出
  - `/api/system/...` - 公司、角色、配置、备份/恢复、自定义报表

### 数据层

```
internal/db/        - SQLite 连接、20 张表结构、幂等迁移与种子数据
internal/repo/      - 数据访问层（CRUD 与统计查询）
internal/service/   - 业务逻辑层（审批人解析、通知机器人、逾期扫描、短链下载、报表执行）
internal/xlsx/      - Excel 导入导出与模板生成
internal/static/    - SPA 静态资源托管（.br/.gz 协商、缓存头、路径穿越防护）
internal/scheduler/ - 内置 Cron 定时调度（替代原容器内 cron + start.sh）
web/lib/types/      - 前端 TypeScript 领域类型定义
```

- **Repository 模式：** 所有数据库操作通过 `internal/repo/` 进行
- **严格 401/403 鉴权：** 除健康检查、随机短链下载（`GET /api/downloads/{id}`）、公开上传预览（`GET /api/uploads/{id}`）及带合法 `x-cron-secret` 的逾期扫描外，所有 `/api/*` 在无有效 Token 时严格返回 `401`；管理员接口对非管理员严格返回 `403`

### 审批系统

审批与资产/耗材操作绑定，而非独立系统：

- `asset_operations` - 记录业务操作（采购、入库、借用等）
- `asset_approval_requests` - 与操作关联的审批请求
- `asset_action_configs` - 配置哪些操作需要审批

审批状态：`pending`、`approved`、`rejected`、`cancelled`

### 权限模型

通过环境变量控制的三类用户：

1. **Admin**（`ASSET_HUB_ADMIN_USER_IDS`）：系统管理全部权限
2. **Approver**（`ASSET_HUB_APPROVER_USER_IDS`）：可执行审批
3. **User**：可提交申请、查看自己的数据

权限检查：`internal/auth/auth.go` 提供 `IsAdmin`、`IsApprover`、`CanApprove` 服务端鉴权，前端通过 `GET /apps/asset-hub/api/me`（`PermissionProvider.tsx`）获取权威权限状态。

### DooTask 集成

- `@dootask/tools` 2.x：`web/components/providers/DooTaskBridge.tsx` 同步当前用户（仅供界面展示）与主题；`web/lib/dootask.ts` 的 `hosted()` 判断是否在 DooTask 里
- 身份：前端请求带 `Authorization: Bearer <应用令牌>`（`web/lib/http/client.ts`），后端 `internal/auth/auth.go` 向 DooTask 验证得到用户，不信任客户端自报的用户 ID，无合法 Token 一律返回 `401`
- 主程序接口白名单在 `dootask-plugin/version/config.yml` 的 `permissions`，用到新接口要登记
- 下载：`downloadWithDooTask()` 先换 60 秒有效的下载链接（`internal/service/download_link.go`），再交给 DooTask 下载
- 通知：审批用当前用户令牌调用 `dialog/msg/sendbot`；逾期提醒由 Go 内置调度器（`internal/scheduler/scheduler.go`）或带合法 `x-cron-secret` 的 API 触发，用「资产管理」通知机器人的令牌发送（`internal/service/notify_bot.go`）
- 消息卡片：`internal/dootask/client.go`，打开首页入口并带 `?asset=` / `?approval=`，由 `internal/static/static.go` 转到详情页

## 关键约束

1. **规则文件优先：** `docs/rules/*.md` 定义设计规范，修改代码前应先更新规则。

2. **路由国际化：** 所有页面路由必须包含 `{locale}` 段，支持 `zh`、`en`。

3. **主题处理：** 从 URL 参数 `theme` 获取主题；包含 `dark` 则为深色模式，由 `web/index.html` 首屏防白闪脚本与 `web/lib/compat/theme.tsx` 驱动。

4. **单进程轻量交付：** 后端为单一静态 Go 二进制，直接托管 Vite 构建的预压缩静态前端与内置定时调度，严禁引入 Node 运行时或系统 cron 到生产镜像。

## 交互规范

- **提问时附带建议**：当需要向用户提问或请求澄清时，应同时提供具体的建议选项或推荐方案，帮助用户快速决策，而非仅抛出开放式问题

## 语言偏好

- 技术总结和关键结论优先使用简体中文
- 遵循用户明确指定的语言偏好
- 当改动形成自然的提交单元时，附带推荐的 Git commit message

## 规则文件索引

在特定场景下开发时，请参考 `docs/rules/` 中的规则：

| 文件 | 适用场景 |
|------|----------|
| `10-dootask-plugin.md` | 编辑 `dootask-plugin/` 目录 |
| `20-web.md` | Web 应用结构、TypeScript、数据库 |
| `21-web-routing.md` | 页面与 API 路由设计 |
| `30-feature-plan.md` | 功能需求、模块边界 |
| `40-workflow-approval.md` | 审批流程、状态机、DooTask 待办集成 |
| `50-permissions.md` | 权限模型、公司/角色管理 |
