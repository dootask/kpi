## 0.1.0

- 首次发布 DooTask 组织文化与赞赏积分插件（`kudos`），采用 100% MoonBit 1.0 Native 单二进制 + SQLite WAL + React 19 + Tailwind v4 + Radix UI 架构。
- 实现每月赠予额度与永久已获积分双账户分离机制，SQLite 原子事务硬拦给自己发赞赏（HTTP 400 `SELF_KUDOS_FORBIDDEN`）与超月度额度赠予（HTTP 409 `ALLOWANCE_EXCEEDED`）。
- 支持多同事一键赞赏、自定义企业价值观徽章（全站 Lucide 图标 + 语义配色，零原始 Emoji）、文化动态墙、同赞/鼓掌/致敬互动（支持附赠 `+5` 小额加赞）、留言祝福及同步推送精美卡片至 DooTask 文化群。
- 提供按本月 / 本季 / 全年及价值观维度筛选的「获赞之星 Top 榜」「最暖心伯乐榜」「价值观分布」荣耀榜单。
- 完整积分福利商城与行政/HR 核销发放闭环：原子锁防超卖与余额不足（HTTP 409 `OUT_OF_STOCK` / `INSUFFICIENT_POINTS`）、填写发券码一键核销并自动通知员工、驳回或取消自动退还积分与库存。
- 提供完整积分收支明细账本、菜单角标实时同步、防 XSS 奖品图片上传与 60 秒一次性短链、双工作表 `.xlsx` 导出及首启幂等演示数据。
