# 团队账号与密钥保险箱（vault） — DooTask 插件

面向团队的账号与密钥保险箱插件，支持多保险库按成员/部门分权隔离、服务端 AES-256-GCM 强加密、共享 RFC 6238 TOTP 2FA 动态验证码、到期轮换预警与全链路不可篡改审计日志。

## 仓库定位与技术栈
- 插件 ID：`vault`，当前版本：`0.2.0`（保留 `0.1.0/` 原样不动，支持从 `0.1.0` 原地平滑升级、100% 字节级兼容解密旧密文），容器镜像 `dootask/vault:0.2.0`（目标 ≤ 42 MB，实测 ~31 MB）。
- **后端（`src/backend/`）**：MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 + `dootask/tools` + `dootask/plugin_kit` + 极薄 OpenSSL `libcrypto` C FFI `crypto_native.c`，仅链接 `-lcrypto`），内置每 30 分钟到期轮换巡检（`@plugin_kit.run_periodic`）与静态 SPA 托管。
- **前端（`src/frontend/`）**：纯 React 19 + Vite 7 + TypeScript + Tailwind v4 SPA + `radix-ui` + `@dootask/tools` 3.x。
- **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（由 `../_moonbit-kit/sync_kit.sh` 同步）。
- **运行镜像（`src/Dockerfile`）**：3 阶段双架构镜像（`linux/amd64,linux/arm64`），基于 `gcr.io/distroless/cc-debian12`，仅拷贝 `libcrypto.so.3` 至 `/usr/lib`。

## 本地参考：先读本地，别联网

| 代表词 | 用途 | 本机本地路径 |
| --- | --- | --- |
| `ref:dootask` | 主程序源码（含 `docs/microapp-window/contract.md`） | `/home/coder/workspaces/dootask` |
| `ref:tools` | `@dootask/tools` 3.x 前端库 + SDK | `/home/coder/workspaces/dootask-tools` |
| `ref:appstore-docs` | 官方插件开发文档 `apps/_/README_CN.md` | `/home/coder/workspaces/dootask-appstore/appstore/apps/_/README_CN.md` |

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/vault/'`
2. `0.2.0/nginx.conf`：`location /apps/vault/ { proxy_pass http://vault:3000/; }`（剥离前缀）
3. `0.2.0/config.yml`：`menu_items[0].url: "apps/vault/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容剥离前缀 `/api/*` 与直连 `/apps/vault/api/*`，同时提供 `/api/items*` 与 `/api/credentials*` 别名；静态资源经 `@plugin_kit.serve_static` 托管。

## 加密与安全红线（零妥协）
- **AES-256-GCM 字节级向后兼容 `0.1.0`**：
  - 主密钥优先级：`VAULT_MASTER_KEY`（去空白 ≥ 16 字符）→ `VAULT_MASTER_KEY_FILE` / `<DATA_DIR>/.master.key`（读取 ≥ 32 字符，否则 OpenSSL `RAND_bytes(48)` 生成 base64url 并 `0600` 落盘）；
  - 派生算法：RFC 5869 HKDF-SHA256（`salt = "dootask-vault-v1-salt"`、`info = "aes-256-gcm-master-key"`、`len = 32`）；
  - 密文信封：`v1:<base64(12B IV)>:<base64(16B AuthTag)>:<base64(ciphertext)>`，凭据载荷绑定 `AAD = "cred:<itemId>"`；
  - 严禁手搓 AES/GCM，全部经 `crypto_native.c` 调用 OpenSSL `EVP_aes_256_gcm()` 与 `RAND_bytes()`。
- **鉴权红线**：除 `GET /api/health` 外，所有 `/api/*` 强制验证 `Authorization: Bearer <token>`（反查 DooTask `/api/users/info` 保留 `department`），缺失或无效必返回 `HTTP 401`。
- **列表零明文泄露**：`GET /api/items` / `GET /api/credentials` / `GET /api/items/:id` 绝不查询或返回任何明文敏感字段与 `secret_ciphertext`。
- **显式解密 + 审计留痕**：显式查看/复制/取码仅走 `POST /api/items/:id/reveal` 与 `POST /api/items/:id/totp`，验证保险库 RBAC（未授权返回 `HTTP 403`）并同步追加写入不可篡改 `audit_logs`。
- **提醒零明文外泄**：到期轮换机器人卡片（`.open-micro-app` 深链）与一键创建轮换任务严禁包含任何凭据明文。

## UI 与宿主集成规则
- 通透无边框顶栏（`bg-transparent`，`header.bottom -> firstContentBlock.top = 16px`），`28×28` `#84c56a` 图标盒，分段胶囊轨与垂直居中角标，避让 `--capsule-top` / `--capsule-inset` / `--overlay-top` / `--safe-area-bottom`。
- 0 原生 `<select>`（全 Radix `AppSelect`）、无手动语言切换按钮、一次性深链参数 `tab`/`itemId` 消费后自动清理 URL（保留 `theme`/`lang`）、SWR 切 Tab 零骨架屏闪烁、抽屉/弹窗进出场平滑动效且退场内容冻结、高风险操作统一走原生 `dialog.confirm`、全局返回栈用 `connectBackLayers`。

## 常用验证命令
```bash
cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native
cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server
cd src/frontend && npx tsc --noEmit && pnpm build
docker build -t dootask/vault:0.2.0 -f src/Dockerfile src
```

## 目录
`0.1.0/` 历史版本目录（严禁修改）；`0.2.0/` 当前版本目录；`src/backend/` MoonBit 后端 + `crypto_native.c`；`src/frontend/` React 19 SPA 前端；`src/packages/` 共享包；`src/Dockerfile` 双架构镜像；`.github/workflows/` CI 与发版工作流。
