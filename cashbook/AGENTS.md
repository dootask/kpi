# Cashbook 插件项目指引

本仓库是 `cashbook`（现金盘点 · MoonBit 1.0 Native）独立插件仓库，采用 A 型扁平目录布局。

## 目录与技术栈

- 后端：`src/backend/` — MoonBit 1.0 Native 单二进制（`dootask/cashbook_server`），复用 `src/packages/plugin-kit` 与 `src/packages/dootask-tools`，SQLite（WAL + `PRAGMA foreign_keys = ON`）持久存储。
- 前端：`src/frontend/` — React 19 + Vite 7 + Tailwind CSS v4 + Radix UI + Lucide Icons，编译到 `src/frontend/dist/` 并生成 `.br` / `.gz` 预压缩产物。
- 部署清单：`0.1.0/` — `config.yml`、`docker-compose.yml`、`nginx.conf`、`openapi.yaml`、`ai-kb/{zh,en}`、`CHANGELOG*.md`。
- 构建配置：`.build.yml` + `src/Dockerfile`（Distroless 轻镜像 `dootask/cashbook:0.1.0`）。

## 领域不变量与红线

1. **明确不注册主程序全局搜索协议（`search:`）**。
2. **金额全程使用最小单位整数（`Int64`）**：禁止使用浮点计算余额、实盘、差异或移交金额；跨币种严禁净额合并或互转。
3. **盲盘隔离**：首轮盘点封存前，收银角色与 AI 在所有读取、详情、流水、聚合与导出接口均不可获取账面余额或反推合计。
4. **独立复核与双人签交**：错账反向复核、盘盈盘亏调整复核、在途损失复核均须 `reviewer_id != requester_id`；交班双签须 `handover_signer != receiver_signer`。
5. **在途守恒与并发安全**：移交发送后恒满足 `sent_minor = received_minor + returned_minor + loss_minor + outstanding_minor`；接收/退回/损失复核使用 SQLite 条件乐观锁防并发双收。
6. **不可变历史**：已过账流水不可编辑/删除，已封存盘点不可修改，已关班不可补插或重开，晚到款须在当前活动班创建补正记录并引用原班。
7. **UI 与白标规范**：严格遵循上级目录 `UI_GUIDELINES.md` 与 `LOCAL_DEV.md`；面向终端用户的界面文案、报错与文档使用 OEM 白标中性表述。

## 常用命令

```bash
# 后端测试
cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native

# 前端类型检查与构建
cd src/frontend && pnpm typecheck && pnpm build

# 本地构建镜像
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/cashbook 0.1.0
```
