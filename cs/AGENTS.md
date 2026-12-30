# AGENTS.md — `cs`（客户成功与续约健康度）

本仓库为独立插件 `cs`（客户成功与续约健康度），采用 **MoonBit 1.0 Native 单二进制 + SQLite WAL + React 19 / Vite / Tailwind v4** 架构，扁平版本目录 `0.1.0/`。

## 架构与边界
- **不实现主程序全局搜索协议（`search:`）**，仅在插件内提供显式参数筛选。
- **成交后边界**：只覆盖成交后客户成功、里程碑采用、健康评分、风险挽回与续约行动，不复制售前 CRM 漏斗、正式合同签约、报价或财务回款。
- **核心不变量**：
  - 评分卡发布要求权重合计严格等于 100%；指标超新鲜度窗口即视为缺数；覆盖度 `< 80%` 判 `unknown`（不计入健康绿灯）；`80% <= coverage < 100%` 标估算并列明缺数；旧健康快照永不覆盖。
  - 同一 `(service_id, rule_key)` 活动信号按 `episode_no` 去重；认领（acknowledge）不等于恢复（resolve）；恢复后再次触发创建新 episode。
  - 里程碑验证必须具备可核成果证据，提交人与复核人必须分离；延期保留 `original_due_on`。
  - 续约到期不自动判流失（停留 `pending_confirmation`）；确认 `renewed` 需正式续签来源或独立双人确认，且同一周期确认后仅生成一个新续约周期；`deferred` 必填 `revisit_on`。
  - 联系人敏感字段（手机/邮箱）与合同参考金额受列级权限控制，系统管理员未显式授权也不默认拥有敏感联系人读取权。
  - 所有面向终端用户的界面文案、文档、CHANGELOG、AI 知识库必须保持 OEM 白标中性文案，不硬编码特定宿主品牌词。

## 目录结构
- `config.yml` / `.build.yml` / `logo.svg` / `README*.md`：商店包根元数据与构建清单
- `0.1.0/`：`config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`CHANGELOG*.md`、`ai-kb/{zh,en}/`
- `src/packages/`：从 `../_moonbit-kit` 内联同步的 `plugin-kit` 与 `dootask-tools`
- `src/backend/`：MoonBit 1.0 Native 后端（`types.mbt`、`db.mbt`、`domain.mbt`、`db_ops.mbt`、`router.mbt`、`backend_test.mbt`、`cmd/server/main.mbt`）
- `src/frontend/`：React 19 + Vite + Tailwind v4 SPA（`src/lib/use-animated-presence.ts` 双 Effect + 回流守卫、`src/lib/host-layout.ts` 动态胶囊防抖、独立 `<Suspense>` 懒加载抽屉）

## 常用开发命令
```bash
# 同步共享 MoonBit Kit
../_moonbit-kit/sync_kit.sh .

# 运行后端单元测试（CS-01..CS-06）
cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native

# 构建前端与 .gz/.br 预压缩产物
cd src/frontend && pnpm build

# 本地构建容器镜像
../../dootask-skills/skills/create-plugin/scripts/build_image.sh . 0.1.0

# 上传到本机开发应用商店并安装
../../dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh . 0.1.0 kuaifan
doo app install community_kuaifan_cs
```

## 安全红线
- 严禁在 `../dootask` 执行 `./cmd dev|prod|build`。
- 严禁在无 `docker-compose.yml` 目录运行 `docker compose up`。
- 刷新主 Nginx 须使用 `flock /tmp/dootask-nginx-reload.lock bash -c 'sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload'`。
- 未经用户确认严禁 `git push` 或打发布 tag。
