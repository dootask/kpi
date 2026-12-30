# Events（活动报名）插件项目记忆

## 1. 应用基本信息
- **AppID**：`events`（本机社区安装名 `community_kuaifan_events`）
- **访问路径**：
  - 工作台：`/apps/events/`
  - 公开报名与自助查票：`/apps/events/p/:slug`
  - 电子门票：`/apps/events/ticket/:code`
  - 电子参会证书（已签到解锁）：`/apps/events/certificate/:code`
  - 现场签到欢迎大屏与抽奖：`/apps/events/wall/:slug`（带 `?key=<wallKey>` 解锁持久化大屏抽奖）
- **技术栈**：100% MoonBit 1.0 Native 单二进制后端（SQLite WAL + `plugin-kit`） + React 19 + Vite 7 + Tailwind v4 + `@dootask/tools` 3.x 前端
- **三阶段 Docker 镜像**：`dootask/events:0.1.0`（Node 22 + pnpm 10 含 `.br`/`.gz` 预压缩 → MoonBit Native release → `gcr.io/distroless/cc-debian12`）

## 2. 核心业务契约
- **表结构与幂等迁移**：`events`、`registrations`、`ticket_types`、`event_sessions`、`event_feedbacks`、`reminder_logs`、`lottery_draws`、`meta_flags`。`db.mbt` 启动时通过 `PRAGMA table_info(...)` 幂等补齐增量列，确保旧版 `0.1.0` 数据卷零丢失升级。
- **多票种独立候补与同行人代报**：每个票种独立校验名额与 FIFO 候补顺位；支持单次最多 +4 位同行人（共 5 人）并分配唯一 `ticket_code` 与共享 `group_code`；取消报名或调高票种名额时按票种独立递补转正。
- **自助查票与取消**：`/api/public/events/:slug/lookup` 与 `/self-cancel` 支持凭手机号/邮箱检索本人及同行人全部门票并自助取消触发递补。
- **会前提醒**：`@plugin_kit.run_periodic` 60 秒周期扫描（防重记录 `reminded_at`），详情抽屉支持手动触发与日志追踪（无群/离线优雅降级）。
- **证书、满意度、大屏与抽奖**：签到核销自动解锁证书与 1–5 星回访；欢迎大屏 3 秒增量轮询（无 PII 泄露）；现场抽奖使用 `/dev/urandom` 洗牌并防重复中奖落库 `lottery_draws`；导出支持 UTF-8 BOM CSV 与多工作表 `.xls`。

## 3. 开发与验证命令
- 后端测试：`export PATH="$HOME/.moon/bin:$PATH" && cd src/backend && moon test --target native`
- 前端检查与构建：`cd src/frontend && pnpm typecheck && pnpm build`
- 本地构建镜像：`/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/events 0.1.0`
- 上传与安装（加锁，**绝不加 `--delete-data`**）：`flock /tmp/dootask-local-deploy.lock ...`
