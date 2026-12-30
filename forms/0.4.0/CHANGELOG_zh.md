## 变更

- 后端整体迁移至 100% MoonBit 1.0 Native 单二进制服务（`gcr.io/distroless/cc-debian12`，镜像体积 ≤ 35 MB），100% 兼容旧 `0.3.2` SQLite 数据库表结构与上传附件目录（`forms-data:/app/data`），支持原地无感平滑升级。
- 前端升级为纯 React 19 + Vite 7 + Tailwind v4 SPA（`base: '/apps/forms/'`），完整保留全部 18 种题型设计器与渲染器、条件显示逻辑、多页 `page_break` 跳页规则、全 Radix `AppSelect`（0 个原生 `<select>`）及 `?embed=1` 真透明嵌入与 `resize` 高度同步。
- 升级 Excel（`.xlsx`）导出为前端 SheetJS 生成真 `.xlsx` 工作簿（自动中英文列宽 `!cols`）并经 `POST /api/exports` 换取 60 秒一次性短链下载（二次 GET 返回 `404`），同时保留 CSV 导出兼容。
- 强化安全与交互体验：SQLite `BEGIN IMMEDIATE` 事务级选项名额防超卖、所有内部 `/api/*` 强制 Bearer Token 鉴权（无令牌必返 `401`）、上传深度拦截 `.svg/.html/.js/.php/.exe` 及伪装脚本（返回 `400`）、SWR 切 Tab 零骨架屏闪烁以及抽屉/弹窗平滑进出场与退场内容冻结。
