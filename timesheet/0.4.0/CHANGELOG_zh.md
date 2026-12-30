## 变更

- 后端由 Node.js / TanStack Start 原地平滑迁移至 100% MoonBit 1.0 Native 单二进制架构，前端升级为纯 React 19 + Vite 7 + Tailwind v4 SPA，镜像体积精简至 35 MB 以内，同时 100% 兼容 `0.3.1` 旧版 SQLite 数据卷实现零数据丢失原地升级。
- 工时、负荷与跨项目报表真 Excel（`.xlsx`）双工作表导出（`工时明细` + `项目汇总`，自动中文列宽 `!cols`）升级为前端 SheetJS 构造并经 `POST /api/exports` 换取 60 秒一次性安全短链（二次访问返回 `404`），同时保留 CSV 兼容导出。
- 为「我的工时 / 周报审批 / 资源负荷 / 项目报表 / 提醒设置」5 个页签增加内存级 SWR 缓存与弹窗离场内容冻结动效，实现切 Tab 零骨架屏闪烁与丝滑交互。
- 调整 `nginx.conf` 为剥离前缀反代，后端定时漏填提醒切换至内置 `@plugin_kit.run_periodic` 调度。
