# Calibration Control (`calibrate`) 项目记忆

## 概述

- **插件名**：量检校准 / Calibration Control
- **AppID**：`calibrate`（本机社区落地名 `community_kuaifan_calibrate`）
- **形态**：前后端自建镜像型（A 型扁平 `0.1.0` 目录布局）
- **技术栈**：MoonBit 1.0 Native 单二进制后端 + SQLite（WAL/外键/短事务/幂等键/本地 outbox/追加审计）+ React 19 + Vite + Tailwind v4 SPA + `gcr.io/distroless/cc-debian12` 极轻运行镜像
- **路由前缀**：`/apps/calibrate/`（Nginx 反代剥离前缀转发至容器 `calibrate:3000`）
- **边界**：不替代产品检验记录（`inspect`），不做维修工单、实验室 LIMS 或采购；**不实现主程序全局 `search:` 协议**，仅提供编号、类型、位置、状态与日期显式过滤。

## 目录结构

- `config.yml` / `logo.svg` / `README.md` / `README_zh.md` / `.build.yml`
- `0.1.0/`：`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`CHANGELOG.md`、`CHANGELOG_zh.md`、`ai-kb/{zh,en}/`
- `src/packages/`：同步自 `../_moonbit-kit` 的 `plugin-kit` 与 `dootask-tools`
- `src/backend/`：MoonBit 1.0 Native 后端（`types.mbt`、`decimal.mbt`、`db.mbt`、`db_ops.mbt`、`router.mbt`、`backend_test.mbt`、`cmd/server/main.mbt`）
- `src/frontend/`：React 19 + Vite + Tailwind v4 SPA

## 关键业务不变量

1. `instruments` 的 `(scope, code)` 唯一；`certificates` 的 `(scope, cert_no)` 唯一；`valid_until >= calibration_date` 防倒序。
2. 校准点严格按定点整数运算计算 `error = measured - standard`（避免浮点误差），并固化单位换算与舍入模式。
3. 并发审核（`POST /api/calibration-jobs/{id}/review`）在事务内校验 `status = 'awaiting_review' AND version = ?`，仅允许一人成功，其余返回 `409`。
4. 超差或判定不合格立即将设备置为 `quarantined`，阻止新使用日志（`POST /api/instruments/{id}/usage-check` 返回 `409`），除非质量负责人签发更早到期的临时放行；同时自动汇总“自上次合格至今”的使用记录创建追加式影响评估单。
5. 二维码扫码接口（`GET /api/labels/scan/{code}`）仅投影授权字段（编号、名称、状态、有效期、限制条件、位置），不泄露费用、内部审计或证书附件。
6. 全部用户可见文案保持 OEM 白标中性，不硬编码特定宿主品牌名。

## 常用研发命令

- 后端单测：`export PATH="$HOME/.moon/bin:$PATH" && cd src/backend && moon test --target native`
- 前端构建：`cd src/frontend && pnpm install && pnpm typecheck && pnpm build`
- 镜像构建：`docker build -t dootask/calibrate:0.1.0 -f src/Dockerfile src`
- 本地上传安装：先打包上传 `doo app upload`，再 `doo app install community_kuaifan_calibrate --version 0.1.0 -y`
- Nginx 刷新：`flock /tmp/dootask-nginx-reload.lock bash -c 'sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload'`
