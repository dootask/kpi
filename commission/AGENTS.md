# 销售提成（Sales Commission）— 插件开发指引

面向销售、运营、薪酬与财务团队的销售提成核算工作台。appid `commission`，MoonBit 1.0 Native 单二进制 + `src/packages/kit` + SQLite WAL 持久卷 + React 19 + Vite + Tailwind v4（构建预压缩 `.br`/`.gz` 由 `static_spa` 托管），遵循应用协议 v2（主程序 `>= 1.11.0`，`@dootask/tools` 3.x）。

## 本地参考

查 API / 约定 / 宿主行为时优先读本机源码：

| 代表词 | 用途 | 本机本地路径 |
| --- | --- | --- |
| `ref:dootask` | 主程序源码（`tokens.css` / `base.css` / `microapp/host.ts`） | `/home/coder/workspaces/dootask` |
| `ref:tools` | `@dootask/tools` 3.x 前端库与后端 SDK | `/home/coder/workspaces/dootask-tools` |
| `ref:kit` | MoonBit 插件公共套件（只读参考，严禁修改原目录） | `/home/coder/workspaces/dootask-plugins/_moonbit-kit` |
| `ref:procurement` | 同栈 MoonBit + React 19 样板 | `/home/coder/workspaces/dootask-plugins/procurement` |

## 核心约束与防踩坑

- **basePath 四处一致**：前端 `vite.config.ts` (`base: '/apps/commission/'`)、`0.1.0/nginx.conf` (`location /apps/commission/`)、`0.1.0/config.yml` (`menu_items.url`) 与后端静态托管前缀 `"/apps/commission"`。
- **整数分与基点精度铁律**：金额一律使用 `Int64` 分（cents），比例与分摊一律使用 `Int64` 基点（`10000 bps = 100%`）。
- **分摊与模式校验**：多人分摊基点总和严格等于 `10000`，尾分采用最大余数法 + 固定 `user_id ASC` 顺序；`deal_pool`（先算单笔池再分）与 `personal_cumulative`（按个人累计阶梯）互斥。
- **锁单不可变与跨期原规则追回**：财务锁单冻结 `plan_snapshot_json` 与 `earning_entries.is_locked = 1`，后续改方案或重算绝不改变历史已锁结算单；跨期退款读取原单冻结快照回算 `should_earn - already_net_earned`，追回总额不超原累计，且 `receipts.source_no` 唯一键杜绝重复追回。
- **严格隐私隔离**：普通销售角色仅可查看本人提成、本人结算单与本人异议，访问他人明细/公式一律返回 `403 Forbidden`；异议转任务（`addTask`）正文严禁写入任何收入或提成金额。
- **OEM 白标中性文案**：所有面向终端用户的界面文案、报错提示、商店说明、CHANGELOG 与知识库禁止出现特定宿主品牌词。

## 常用命令

```bash
# MoonBit 后端单测（含全部首发阻断用例）
export PATH="$HOME/.moon/bin:$PATH"
cd src/backend && moon test --target native

# 前端类型检查与构建
cd src/frontend && pnpm typecheck && pnpm build

# 构建容器镜像
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/commission 0.1.0
```
