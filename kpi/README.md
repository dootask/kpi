# KPI — DooTask 绩效考核插件

DooTask KPI 绩效考核插件是面向企业与团队的绩效管理应用，直接沿用 DooTask 组织架构与成员身份，支持指标模板配置、员工自评、主管评议、邀请评分、异议申诉与统计报表导出。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="KPI 绩效考核界面预览" src="docs/preview.webp">
</picture>

## 功能概览

- **全流程考核管理**：支持 HR 发起考核、员工自评、主管评估、HR 审核与员工确认，关键节点通过 DooTask 机器人自动通知。
- **KPI 模板与绩效规则**：维护可复用的考核指标模板，按无邀请评分与有邀请评分场景灵活配置自评、上级与邀请评分权重并自动计分。
- **邀请评分（360° 评价）**：HR 可邀请跨部门同事参与评分，实时跟踪待接受、进行中、已完成与已拒绝状态。
- **异议申诉处理**：员工在待确认状态可提交评分异议，HR 复核并按需调整最终得分，全流程留痕可追溯。
- **组织同步、数据迁移与导出**：直接读取 DooTask 部门、成员与负责人关系；支持旧版数据迁移、多维统计图表、Excel 报表导出与数据备份。

## 技术架构

- **后端**：Go 1.23 单进程服务（`server/`），基于 Gin + GORM + SQLite + Excelize，负责业务逻辑、DooTask 身份鉴权、机器人通知与前端静态资源托管。
- **前端**：React 19 + TypeScript + Vite SPA（`src/`、`app/`、`components/`、`lib/`），采用 Tailwind CSS v4、Radix UI、React Hook Form、Zod 与 Recharts，通过 `@dootask/tools` 与 DooTask 宿主深度集成。
- **插件适配层**：`dootask-plugin/` 目录存放应用商店元数据、菜单配置、权限白名单、OpenAPI 规范与 AI 助手知识库。

## 目录结构

```text
kpi/
├── src/               # Vite SPA 入口与路由装配
├── app/               # 业务页面模块（考核、模板、规则、邀请评分、统计、迁移、备份等）
├── components/        # 通用与 UI 组件
├── lib/               # 接口封装与工具函数
├── server/            # Go 后端服务（handlers、models、routes、utils）
├── dootask-plugin/    # DooTask 应用商店插件配置、中英文说明与知识库
├── docs/              # 浅色/深色界面预览图
└── Dockerfile         # 多阶段生产镜像构建（Vite SPA + Go 单进程）
```

## 本地开发与构建

### 环境要求

- Node.js 20+
- Go 1.23+

### 启动开发环境

```bash
# 安装前端依赖
npm install

# 安装后端依赖
cd server && go mod tidy && cd ..

# 同时启动 Go 后端与 Vite 前端开发服务器
npm run dev:all

# 或分别启动
npm run dev                                  # Vite 前端开发服务器
cd server && CGO_ENABLED=1 go run main.go    # Go 后端（默认端口 8080）
```

### 类型检查与生产构建

```bash
npm run typecheck    # TypeScript 类型检查
npm run build        # 构建 Vite SPA 产物至 dist/（含 .br/.gz 预压缩）
docker build -t dootask-kpi .
```

## DooTask 插件说明

- `dootask-plugin/config.yml`：插件元数据、分类与 OpenAPI / 知识库声明。
- `dootask-plugin/version/config.yml`：菜单入口、HR 角色安装参数与主程序权限白名单。
- `dootask-plugin/README_zh.md` / `dootask-plugin/README.md`：面向 DooTask 应用商店的中英文用户说明。

---

## 关于 DooTask

本插件为开源项目协作与即时通讯平台 **[DooTask](https://github.com/kuaifan/dootask)** 的官方生态应用，安装 DooTask 后即可在应用商店一键启用。

- 主程序源码：[https://github.com/kuaifan/dootask](https://github.com/kuaifan/dootask)
- 官方网站：[https://www.dootask.com](https://www.dootask.com)
