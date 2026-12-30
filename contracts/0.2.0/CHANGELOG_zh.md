## 变更

- 后端整体迁移至 100% MoonBit 1.0 Native 单二进制服务（`gcr.io/distroless/cc-debian12`，镜像体积 ≤ 35 MB），100% 兼容旧 `0.1.0` SQLite 数据库与合同扫描件目录，支持原地平滑升级。
- 前端升级为纯 React 19 + Vite 7 + Tailwind v4 SPA，采用 SheetJS 前端构造双工作表真 Excel（`.xlsx`：「合同台账」+「收付款计划」，自动中文列宽），经 `POST /api/exports` 换取 60 秒一次性下载短链并保留 CSV 兼容。
- 加固安全边界：所有内部接口强制验证 Bearer Token，一次性下载短链消费即失效（二次 GET 返回 `404`），上传接口深度拦截 `.svg/.html/.js/.php/.exe` 及伪装脚本（返回 `400`）。
- 精细化打磨交互体验：SWR 切 Tab 零骨架屏闪烁、抽屉/弹窗退场内容冻结防抖动、KPI 卡片 `ring-inset` 选中态高亮。
