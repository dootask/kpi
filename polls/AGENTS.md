# Polls 插件项目记忆

本目录为「投票约时（`polls`）」独立插件仓库（扁平 A 型布局）。

## 架构概览

- **AppID**：`polls`（本机安装前缀 `community_kuaifan_polls`）
- **访问路径**：`/apps/polls/`（公开投票页 `/apps/polls/p/:token`，支持 `?embed=1&hideHeader=1&theme=&lang=`）
- **后端**：MoonBit 1.0 Native 单二进制（`src/backend/`）+ SQLite WAL（`DATA_DIR/polls.db`，平滑增量 `ALTER TABLE` 迁移），复用内联的 `src/packages/plugin-kit` 与 `src/packages/dootask-tools`（由工作区根目录 `_moonbit-kit/sync_kit.sh` 同步）。
- **前端**：React 19 + Vite + Tailwind v4（`src/frontend/`），构建时通过 Node zlib 预压缩 `.br`/`.gz`，由后端 `static_spa.mbt` 零 CPU 协商托管。
- **容器镜像**：`dootask/polls:<version>`，基于 `gcr.io/distroless/cc-debian12`（目标 `<= 35 MB`）。

## 核心业务逻辑

1. **四种类型**：`schedule`（多日期时间矩阵，`available=+2` / `maybe=+1` / `unavailable=0`，自动推荐最佳时段、支持发起人锁定并导出标准 RFC 5545 `.ics`）、`single`、`multiple`（`minChoices`/`maxChoices`）、`ranked`（Borda 计分制）。
2. **模板与周期复用**：内置 5 套高频模板 + `poll_templates` 自定义模板持久化；`reuse-draft` / `reuse` 自动按周顺延过期日期与截止时间至下一周期。
3. **参与催办与交叉统计**：支持 `targetUserIds` 追踪已投/未投进度并一键催办未投成员（匿名模式下仅暴露参与完成状态，绝不关联选项）；投票记录部门快照，支持按部门 × 选项交叉统计热力表（匿名模式 `<2` 最小样本保护）与 UTF-8 BOM CSV 报表导出。
4. **参与者追加选项与改票控制**：单/多选支持 `allowAddOption`（去重校验 + 记录补充人）与 `allowChangeVote`。
5. **群聊推送与公开链接**：`POST /api/polls/:id/push-groups` 支持 `kind="invite"`（邀请卡片）与 `kind="result"`（结果公告卡片）；公开页 `/api/public/polls/:token` 支持外部防刷票投票与定档 `.ics` 下载。

## 常用开发命令

```bash
# MoonBit 后端检查与测试
export PATH="$HOME/.moon/bin:$PATH"
cd src/backend && moon check --target native && moon test --target native

# 前端类型检查与构建
cd src/frontend && pnpm typecheck && pnpm build

# 本地构建镜像（从工作区根目录执行）
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh polls 0.1.0
```
