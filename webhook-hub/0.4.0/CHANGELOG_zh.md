## 变更

- 将后端运行时从 Node / TanStack Start 迁移至 MoonBit 1.0 Native 单二进制服务搭配 React 19 Vite SPA 前端，容器镜像体积大幅缩减至 ~32 MB，并 100% 兼容 0.3.1 存量 SQLite 数据原地平滑升级。
- 强化出站 Webhook SSRF 严防校验，全面拦截回环、内网网段与云元数据地址（返回 HTTP 400），并支持标准 CA 证书校验的出站 HTTPS 投递。
- 为抽屉与弹窗补齐平滑进出场动效及退场内容冻结，并优化切页 SWR 零骨架屏闪烁体验。
