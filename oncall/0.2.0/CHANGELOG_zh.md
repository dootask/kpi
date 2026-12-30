## 变更

- 后端由 Node.js / TanStack Start 平滑迁移至 100% MoonBit 1.0 Native 单二进制架构，前端升级为纯 React 19 + Vite 7 + Tailwind v4 SPA，镜像体积精简至 35 MB 以内，同时 100% 兼容 `0.1.0` 旧版 SQLite 数据卷实现零数据丢失原地升级。
- 排班表真 Excel（`.xlsx`）双工作表导出（`排班明细` + `值班统计汇总`，自动中文列宽）升级为前端 SheetJS 构造并经 `POST /api/exports` 换取 60 秒一次性下载短链，同时保留 CSV 兼容导出。
- 为「排班日历 / 换班与交接 / 排班组管理」增加内存级 SWR 缓存，切 Tab 零骨架屏闪烁，并保持抽屉与弹窗退场内容冻结无抖动。
- 调整 `nginx.conf` 为剥离前缀反代，后端定时值班提醒切换至内置 `@plugin_kit.run_periodic` 调度。
