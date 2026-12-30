# 更新日志

## 0.1.0

- 集成与自动化中心（`webhook-hub`）首个正式版本发布。
- 内置 6 套入站连接器模板：GitHub、GitLab、Gitea、Sentry、Prometheus / Alertmanager、通用 JSON Webhook。
- 支持 HMAC-SHA256 / Token 严格验签、密钥掩码展示与一键重置。
- 支持可视化路由规则编排：按事件类型与字段路径匹配条件，支持「集成助手」机器人推送 Markdown 卡片到 DooTask 成员或群组（自动拉群），以及自动/原生弹窗创建 DooTask 任务。
- 内置签名测试事件模拟器、投递日志检索与一键重放、失败告警通知（5 分钟防抖）与菜单角标、近 7 天概览统计看板及 60 秒短链 CSV 导出。
