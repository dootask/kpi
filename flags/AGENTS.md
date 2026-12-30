# 灰度开关（flags）项目指引

## 项目概述
- **插件 ID**：`flags`（本机社区安装 ID：`community_kuaifan_flags`）
- **版本**：`0.1.0`
- **分类**：`development`, `automation`
- **形态**：扁平 A 型单镜像插件（React 19 + Vite + Tailwind v4 SPA 前端 + Go 1.25 `CGO_ENABLED=0` 单二进制后端 + SQLite WAL + `sync/atomic.Pointer` 不可变快照缓存 + `alpine:3.20` 运行时）

## 目录结构
- `config.yml`、`logo.svg`、`README.md`、`README_zh.md`、`.build.yml`
- `0.1.0/`：`config.yml`、`docker-compose.yml`、`nginx.conf`、`CHANGELOG.md`、`CHANGELOG_zh.md`、`openapi.yaml`、`ai-kb/`
- `src/shared/golden_cases.json`：Go 与 TypeScript 共享的跨语言规则求值金样本
- `src/backend/`：Go 1.25 后端
  - `internal/eval/`：确定性规则求值引擎、`SHA-256` 10000 桶分桶、循环依赖检测、金样本测试
  - `internal/sdkclient/`：Go 消费端参考实现（ETag/304 + 30s 轮询 + 5 分钟硬过期回退）
  - `internal/store/`：SQLite WAL 持久化、迁移、首次空库订单业务种子数据（支持 `FLAGS_SKIP_SEED=true`）
  - `internal/snapshot/`：按环境维护的 `atomic.Pointer` 不可变快照与 ETag
  - `internal/scheduler/`：渐进扩量后台调度器（执行前核验最新 revision 与 kill_switch）
  - `internal/auth/`：应用令牌反查鉴权与生产双人复核校验
  - `internal/httpapi/`：管理 REST API、SDK 快照/轻量求值接口与 `.br`/`.gz` 预压缩静态 SPA 托管
- `src/frontend/`：React 19 + Vite + Tailwind v4 前端（遵循上级 `UI_GUIDELINES.md`，含纯 TypeScript 同步求值引擎 `src/lib/evaluator.ts` 与金样本单测）

## 开发与验证命令
- Go 单测与金样本测试：`cd src/backend && go test -v ./...`
- 前端 TS 金样本测试：`cd src/frontend && pnpm test`
- 前端类型检查与构建：`cd src/frontend && npx tsc --noEmit && pnpm build`
- 镜像构建：`/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/flags 0.1.0`
- 上传与安装（须在 `/tmp/dootask-local-deploy.lock` 下串行执行）：
  `upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/flags 0.1.0 kuaifan && doo app install community_kuaifan_flags --yes`

## 约束提醒
- 所有面向终端用户的界面、报错、文档、OpenAPI 与 AI 知识库保持 OEM 白标中性文案，严禁出现宿主品牌硬编码。
- AI 接口（`0.1.0/openapi.yaml`）仅开放只读查询、模拟评估、版本差异对比与健康查询，严禁授予配置发布或修改权限。
- 所有 UI 改动须遵循上级 `../UI_GUIDELINES.md` 并通过实机交付验收。
