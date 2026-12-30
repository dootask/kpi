## 变更

- 将后端由 Node.js / TanStack Start 原地平滑升级至 MoonBit 1.0 Native 单二进制架构（含极薄 OpenSSL `libcrypto` C FFI 与 SQLite WAL），前端重构为纯 React 19 + Vite 7 + Tailwind v4 SPA。
- 100% 字节级向后兼容解密 `0.1.0` 版本的 SQLite 数据与 AES-256-GCM / HKDF-SHA256 密文及主密钥配置（`VAULT_MASTER_KEY` 与 `.master.key`），升级无缝衔接、零数据迁移。
- 运行时镜像切换为极简 `gcr.io/distroless/cc-debian12`（仅内置 `libcrypto.so.3`），大幅缩减镜像体积、降低内存占用与冷启动延迟。
- 新增免登录 `GET /api/health` 健康检查与 `/api/credentials` 路由别名，继续严格坚守列表零明文、显式解密/取码审计留痕与多保险库成员/部门 RBAC 隔离红线。
- 优化页签切换为 SWR 静默刷新体验，切换页签零骨架屏闪烁。
