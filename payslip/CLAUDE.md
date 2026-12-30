# 工资条 — DooTask 插件

在 DooTask 中发放与查看每月工资条。appid `payslip`，**MoonBit 1.0 Native 单二进制后端 (`src/backend/`) + 纯 React 19 / Vite SPA (`src/frontend/`)** 单镜像全栈（端口 3000，distroless 运行时），数据存容器内 SQLite（挂载卷 `payslip-data:/app/data`）。

> **产品定位**：本插件是「工资条发放 / 展示 / 签收」工具，**不含算薪引擎**——不代算个税、社保、累计预扣等。所有金额（gross/deduction/items）均由管理员**手工算好后录入或导入**，系统只做存储、展示、通知、签收与导出。录入表单与批量导入界面已标注此免责声明（B1）。

## 本地参考：先读本地，别联网

查 DooTask API / 约定 / 主程序行为时优先读本机源码，**别上网搜 DooTask**（线上文档会过时/不准）。下表代表词（`ref:xxx`）按「**本地路径存在就读 → 否则 `git clone --depth=1 https://github.com/<在线仓库> ${DOOTASK_REFS:-/tmp/dootask-refs}/<repo>` 后读**」获取：

| 代表词 | 用途 | 本机本地路径 | 在线仓库（clone 源） |
| --- | --- | --- | --- |
| `ref:dootask` | 主程序源码 | `/home/coder/workspaces/dootask` | `kuaifan/dootask`（公开） |
| `ref:tools` | `@dootask/tools` 前端库 + SDK | `/home/coder/workspaces/dootask-tools` | `dootask/tools`（公开） |

## 架构与雷区（踩了就 404 / 鉴权失效 / 装不上）

- **basePath 一致性**：全是 `/apps/payslip`：`src/frontend/vite.config.ts` 的 `base`、`src/backend/router.mbt` 的 `/apps/payslip` 前缀剥离、`0.3.0/nginx.conf` 的 `location`、`0.3.0/config.yml` 的 `menu_items.url`。
- nginx 需**两个 location**：先 `/apps/payslip/assets/`（剥前缀 → `http://payslip:3000/assets/`），再 `/apps/payslip/`（不剥前缀 → `http://payslip:3000`）。上游必须写**显式端口** `:3000`（漏端口 → 502）。
- 容器监听 **3000**、不对外暴露端口；镜像基于 `gcr.io/distroless/cc-debian12`（仅额外打包 `libcrypto.so.3`），目标体积 < 40 MB、常驻内存 < 8 MB。
- `appid` = 镜像名 `dootask/payslip` = 路径前缀，三者同源别分叉。
- 顶层 `config.yml` 只放元数据；`fields`/`menu_items`/`openapi`/`knowledge_base` 放版本目录（如 `0.3.0/config.yml`）。
- **严格 401 鉴权边界**（`src/backend/router.mbt`）：
  - 公开端点仅限 `/healthz`（含 `/apps/payslip/healthz`）、`/api/ping`、`/api/me`（无 Token 返回 `{ userId: 0, isAdmin: false }`）及 60 秒随机高熵短链下载接口 `/api/downloads/:id`。
  - **其余全部 `/api/*` 业务读写接口无有效 Bearer Token 一律严格返回 `401`**，禁止匿名访问或探测任何业务数据。
  - 管理员 = 配置 `PAYSLIP_ADMIN_USER_IDS` 时仅名单内为管理员；留空时自动回退为 DooTask 系统管理员（`identity` 含 `admin`）。后端凭 `Authorization: Bearer` 调主程序 `/api/users/info` 反查真实 `userid`（60s TTL 缓存）。服务端用到的主程序接口须登记在 `config.yml` 的 `permissions`。
- **查看密码（OpenSSL scrypt 兼容）**：`src/backend/scrypt.mbt` + `src/backend/native_crypto.c` 使用 OpenSSL `EVP_PBE_scrypt`（`N=16384, r=8, p=1, maxmem=32MiB, keylen=32`）+ `CRYPTO_memcmp` 常量时间比对，与原 Node.js `crypto.scryptSync` 存储格式 `<saltHex>:<hashHex>` **100% 字节级兼容**。
- **静态资源缓存与预压缩**：
  - `src/frontend/vite.config.ts` 内置 `precompressPlugin`，构建期产出 `.br`（Brotli 11）与 `.gz`（Gzip 9）。
  - `src/backend/router.mbt` 的 `serve_payslip_static` 按 `Accept-Encoding` 优先返回 `.br` → `.gz` → 原文件，附 `Vary: Accept-Encoding`；HTML/SPA 回退为 `Cache-Control: no-cache`；`/assets/*` 为 `Cache-Control: public, max-age=31536000, immutable`；缺失静态文件返回 `404` + `Cache-Control: no-store`；路径穿越返回 `400` + `Cache-Control: no-store`。
- **内置定时任务**：`src/backend/cmd/server/main.mbt` 使用 `@plugin_kit.run_periodic(60_000, ...)` 每分钟执行 `run_scheduled_issue()`（定时发放到期与成本阈值拦截）和 `maybe_run_daily_backup()`（容器本地时区 `TZ=PRC` 每日 03:00 自动 `VACUUM INTO` 快照，保留最近 7 份）。
- **数据备份与还原**（`src/backend/dootask.mbt` + `db.mbt`）：在线 `VACUUM INTO` 生成一致性 `.db` 快照落 `data/backups/`；还原时单连接先 `close()` → `native_copy_and_fsync` 覆盖主库并清理 `-wal`/`-shm` → 重试 `reopen()`；下载通过管理员申请 60 秒随机短链 `/apps/payslip/api/downloads/:id`。
- **重客户端库只在事件回调里动态 `import()`**（`xlsx`/`jspdf`/`html2canvas`，见 `src/frontend/src/lib/import.ts`、`pdf.ts`）；导出 HTML 走隐藏 iframe + 全 hex 配色避免 Tailwind v4 oklch 让 html2canvas 报错。

## 命令

```bash
# 后端单元测试（含 scrypt 向量交叉验证、401 鉴权守卫、批量校验、权限隔离、静态缓存与 404）
cd src/backend && moon test --target native && moon check --target native

# 前端类型检查与生产构建（自动产出 .br / .gz 预压缩静态文件）
cd src/frontend && npx tsc --noEmit && pnpm build

# 本地联调（终端 1 跑后端，终端 2 跑 Vite 代理）
cd src/backend && DEV_BYPASS_AUTH=true DATA_DIR=../data STATIC_DIR=../frontend/dist moon run --target native cmd/server
cd src/frontend && pnpm dev

# 构建多阶段极简镜像（tag 必须 = 安装版本号）
docker build -t dootask/payslip:0.3.0 -f src/Dockerfile src
```

## 目录

- `src/backend/`：MoonBit 1.0 Native 后端（`types.mbt`、`db.mbt`、`domain.mbt`、`dootask.mbt`、`router.mbt`、`scrypt.mbt`、`native_crypto.c`、`backend_test.mbt`、`cmd/server/main.mbt`）。
- `src/frontend/`：纯 React 19 + Vite + Tailwind CSS v4 SPA。
- `src/packages/`：本地 MoonBit 共享包（`dootask-tools`、`plugin-kit`）。
- `src/Dockerfile`：三阶段构建（Node 22 Vite SPA → Debian MoonBit Native → Distroless `cc-debian12`）。
- `0.1.0/` – `0.3.0/`：真实版本目录（`config.yml` / `docker-compose.yml` / `nginx.conf` / `openapi.yaml` / `ai-kb/` / `CHANGELOG*.md`）。
- `.build.yml`、`.github/workflows/ci.yml`、`.github/workflows/release.yml`。

**数据模型**见 `src/backend/db.mbt`，核心表（幂等迁移，旧 REAL 元自动迁 INTEGER 分）：
- `payslips`：金额 `gross/deduction/net` 与 items JSON `amount` 均为**分**整数；状态机 `status` (`draft`/`scheduled`/`issued`/`revoked`) + 批次/通知/查看/签收/签名字段。
- `payslip_ack_archives`：已签收工资条重发时的签收回执归档。
- `payslip_disputes`：员工异议与管理员回复/解决记录。
- `salary_templates`：工资项模板。
- `payslip_batches`：批量发放批次。
- `audit_log`：管理写操作与成本越权审计日志。
- `sys_settings`：机器人 token、通知模板、查看密码 scrypt 哈希、成本阈值、公司抬头等。
