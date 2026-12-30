# Asset Hub — DooTask 资产与耗材管理插件

Asset Hub 是面向企业的资产与耗材全生命周期管理插件，集成于 DooTask 工作台，覆盖资产登记、领用借还、审批流转、耗材库存预警、定期盘点与统计报表等核心场景。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Asset Hub 资产管理界面预览" src="docs/preview.webp">
</picture>

## 功能概览

- **资产管理**：固定资产台账、自定义分类、全生命周期操作（采购、入库、领用、借用/归还、维修、回收、报废）、盘点任务与 Excel 导入导出。
- **耗材管理**：耗材台账、出入库与批量操作、最低库存预警、盘点核销与变动审计。
- **审批流转与通知**：审批与资产/耗材操作深度绑定，支持配置审批规则、机器人审批通知与借用逾期定时提醒。
- **系统与报表**：多公司与角色权限管理、首页可视化仪表盘、自定义报表视图及数据备份还原。

## 技术架构

- **后端**：Go 单二进制服务（`cmd/asset-hub` + `internal/`），采用纯 Go SQLite（`modernc.org/sqlite`，WAL 模式）、`excelize/v2` Excel 导入导出与内置 Cron 定时调度，直接托管前端预压缩静态资源（`.br`/`.gz`）。
- **前端**：React 19 + TypeScript + Vite SPA（`web/`），基于 Tailwind CSS v4、Radix UI / shadcn/ui 与 TanStack Table，通过 `@dootask/tools` 与 DooTask 宿主同步身份、语言与主题。
- **插件适配层**：`dootask-plugin/` 目录存放应用商店元数据、菜单入口、权限白名单、OpenAPI 声明与 AI 助手知识库。

## 目录结构

```text
asset-hub/
├── cmd/asset-hub/     # Go 单二进制服务入口
├── internal/          # Go 后端模块（db、repo、service、auth、httpapi、xlsx、scheduler、static）
├── web/               # Vite SPA 前端工程（src/、components/、lib/、messages/）
├── dootask-plugin/    # DooTask 应用商店插件配置、说明与知识库
├── docs/              # 预览图与开发规范文档
└── Dockerfile         # 多阶段生产镜像构建文件
```

## 本地开发与构建

### 后端（Go）

```bash
go test -race ./...          # 运行后端单元测试
go build ./cmd/asset-hub     # 编译单二进制服务
```

### 前端（Vite SPA）

```bash
cd web
pnpm install
pnpm dev                     # 启动前端开发服务器
pnpm typecheck               # TypeScript 类型检查
pnpm build                   # 生产构建（输出预压缩静态资源）
```

### 容器镜像构建

```bash
docker build -t asset-hub .
```

## DooTask 插件说明

- `dootask-plugin/config.yml`：插件元数据与分类配置。
- `dootask-plugin/version/config.yml`：菜单入口、安装参数与主程序接口白名单。
- `dootask-plugin/README_zh.md` / `dootask-plugin/README.md`：面向 DooTask 应用商店的中英文用户说明。

---

## 关于 DooTask

本插件为开源项目协作与即时通讯平台 **[DooTask](https://github.com/kuaifan/dootask)** 的官方生态应用，安装 DooTask 后即可在应用商店一键启用。

- 主程序源码：[https://github.com/kuaifan/dootask](https://github.com/kuaifan/dootask)
- 官方网站：[https://www.dootask.com](https://www.dootask.com)
