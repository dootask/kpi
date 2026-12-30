# Queue Desk (`queue`) 插件项目记忆

## 基本信息
- **AppID**: `queue`（本机商店 ID：`community_kuaifan_queue`）
- **名称**: 排队叫号 / Queue Desk
- **版本**: `0.1.0`（A 型扁平目录）
- **镜像**: `dootask/queue:0.1.0`
- **技术栈**: Go 1.25（`CGO_ENABLED=0`、`net/http` + SSE、`database/sql` + `modernc.org/sqlite`）+ React 19 + Vite + Tailwind CSS v4 + `@dootask/tools` 3.x

## 核心架构与约束
- **状态机**: `waiting -> called -> serving -> completed`; `called -> missed -> called/waiting/expired`; `waiting -> cancelled`（终态不可召回）; `called/serving -> transferred`（跨队列换队，原票终止，新票保留 `parent_ticket_id`）。
- **并发与事务安全**: SQLite WAL + 写事务序列化 + 条件更新领票 + 窗口活动票唯一部分索引，保证双窗同刻抢最后一票严格仅一窗成功。
- **跨午夜隔离**: 按网点 IANA 时区确定 `service_days(site_id, service_date)`，发号器绑定 `(site_id, service_day_id, queue_id)`，跨日自动新开营业日不清空旧服务、不混号。
- **公平优先穿插**: 默认 3:1（每服务 3 张普通票最多穿插 1 张优先票），有普通票在等时不饿死，超长等待自动提权保护。
- **估时规则**: 所有绑定窗口暂停/关闭时立即停止估时（`estimate_status: paused`）；样本不足 3 单标记 `unknown`；否则按近 20 单同类服务中位数 × 前方量 / 可用窗口数给出区间。
- **SSE 与断线重连**: 递增 `call_events.seq` 作为 SSE `id:`，支持 `Last-Event-ID` / `since_seq` 增量补缺与只读快照同步，绝不重播已播旧票；客户端带轮询兜底。
- **三类对外通道**: 墙贴/取号机页（`/kiosk/:token`）、顾客手机候号页（`/ticket/:token`）、只读大厅投屏（`/screen/:token`），均支持 `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en` 与 `dootask:queue:resize`。
- **AI 能力**: `0.1.0/openapi.yaml` 仅开放只读查询（`getMe`, `getDashboard`, `getQueueLoad`, `getWindowStats`, `estimateWait`, `getDaySummary`）；`0.1.0/ai-kb` 提供中英双语知识库。

## 规范红线
- UI 严格遵循工作区 `../UI_GUIDELINES.md`（语义 Token、透明 `body`、双 Effect `useAnimatedPresence`、`@layer components` 包裹 `@media (pointer: coarse)`、禁劫持 `⌘/Ctrl+K`、左置关闭按钮右抽屉 + `holdDrawerCapsule()`）。
- 终端文案、报错与知识库严格白标中性，不硬编码宿主品牌名。
- 严禁在 `../dootask` 执行 `./cmd dev/prod/build`；严禁在无 `docker-compose.yml` 目录运行 `docker compose up`；刷新 Nginx 使用 `sleep 2 && flock /tmp/dootask-nginx-reload.lock docker exec dootask-nginx-3bed84 nginx -s reload`。
