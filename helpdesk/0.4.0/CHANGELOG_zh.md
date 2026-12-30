## 变更

- 后端整体迁移至 100% MoonBit 1.0 Native 单二进制服务（`gcr.io/distroless/cc-debian12`，镜像体积 ≤ 35 MB），100% 兼容旧 `0.3.1` SQLite 数据库（`helpdesk.db`）与上传附件/门户 Logo 目录（`/app/data/uploads`），支持原地平滑升级且原有工单、回复、SLA 策略、FAQ 知识库、满意度评价与门户配置完好保留。
- 前端升级为纯 React 19 + Vite 7 + Tailwind v4 SPA（`base: '/apps/helpdesk/'`），新增 SheetJS 前端多工作表真 Excel（`.xlsx`：「工单明细」+「队列统计汇总」）报表导出，经 `POST /api/exports` 换取 60 秒一次性下载短链（二次 GET 返回 `404`），同时保留 CSV 兼容。
- 加固安全边界：所有内部接口强制验证 Bearer Token（无令牌返回 `401`），公开进度页严格隐藏内部备注与自动分派日志，缺失 `/assets/*` 返回 `404`，附件与门户 Logo 上传经 `@plugin_kit.validate_upload` 深度拦截 `.svg/.html/.js/.php/.exe` 及伪装脚本（返回 `400`）。
- 精细化打磨交互体验：抽屉与新建工单弹窗具备平滑进出场过渡且退场内容冻结防闪烁、SWR 切 Tab 零骨架屏闪烁、全量 Radix `AppSelect` 零原生 `<select>`，并完整保留外部自助门户与透明 iframe 嵌入高度同步。
