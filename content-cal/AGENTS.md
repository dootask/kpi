# 内容排期（content-cal）项目指引

## 项目概述
- **插件 ID**：`content-cal`（本机社区安装 ID：`community_kuaifan_content-cal`）
- **版本**：`0.1.0`
- **分类**：`collaboration`, `customer`
- **形态**：扁平 A 型单镜像插件（React 19 + Vite + Tailwind v4 SPA 前端 + 100% MoonBit 1.0 Native 单二进制后端 + SQLite WAL + distroless 运行时）

## 目录结构
- `config.yml`、`logo.svg`、`README.md`、`README_zh.md`、`.build.yml`
- `0.1.0/`：`config.yml`、`docker-compose.yml`、`nginx.conf`、`CHANGELOG.md`、`CHANGELOG_zh.md`、`openapi.yaml`、`ai-kb/`
- `src/packages/plugin-kit/` & `src/packages/dootask-tools/`：由工作区 `_moonbit-kit/sync_kit.sh` 同步
- `src/backend/`：MoonBit 1.0 Native 后端（SQLite WAL、多渠道与标签管理、内容流转与审核日志、素材上传校验、发布链接回填、月度/成员/渠道统计与 CSV 导出、定时逾期扫描提醒、免登录只读排期共享 API）
- `src/frontend/`：React 19 + Vite + Tailwind v4 前端（遵循上级 `UI_GUIDELINES.md`）

## 开发与验证命令
- 后端测试：`cd src/backend && moon test`
- 前端检查与构建：`cd src/frontend && pnpm typecheck && pnpm build`
- 镜像构建：`/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/content-cal 0.1.0`
- 上传与安装（须在 `/tmp/dootask-local-deploy.lock` 下串行执行）：
  `upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/content-cal 0.1.0 kuaifan && doo app install community_kuaifan_content-cal`

## 约束提醒
- 所有面向终端用户的文案保持 OEM 白标中性，禁止出现宿主品牌硬编码。
- 所有 UI 改动须遵循上级 `../UI_GUIDELINES.md` 并通过实机交付验收。
