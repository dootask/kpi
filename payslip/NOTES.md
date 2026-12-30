# 工资条插件 — 开发笔记（多阶段流水线）

## 阶段0：基础（金额→分 / shadcn 基座 / 交互封装 / 通知后端基建）

本阶段是后续所有模块的地基，已 `cd src && pnpm build` 通过，并用真实构建产物起服务端到端验证。

### 1) 金额一律「分」整数

- **存储与计算全用「分」整数**，仅展示层 ÷100 → 元。`payslips` 的 `gross/deduction/net` 与 `items[].amount` 均为分。
- `src/src/lib/db.ts`：
  - 表列改为 `INTEGER`（`CREATE_PAYSLIPS` 常量，新装即分）。
  - **幂等迁移** `migrateMoneyToCentsIfNeeded()`：用 `PRAGMA table_info` 自检 `gross` 列类型，若是旧版 `REAL`（元）→ 重建表为 INTEGER + 顶层金额 ×100 + items JSON 内 `amount` ×100。迁移后列为 INTEGER，自检不再命中，**天然幂等**（已验证：旧库迁移正确、再开不二次放大）。
  - 新增 `sys_settings(key,value,updated_at)` 表（见 4）。
  - 种子数据改为分（如 12000 元 = `1_200_000` 分）；`upsert` 对金额 `Math.round` 兜底，`net` 按分算。
- `src/src/lib/format.ts`：`formatMoney(cents)` 接收**分** → `¥元`（千分位两位小数）；新增 `yuanToCents()/centsToYuan()`。
- `src/src/lib/types.ts`：金额字段注释标注「分」。
- `src/src/routes/api/payslips.ts`：POST 校验/取整按分（`Math.round`）。
- 前端发放表单**输入元、提交前 `yuanToCents` 转分**（见 payslip-form.tsx）。
- 列表/详情/录入/删除均已随之更新，金额显示正确（验证 `formatMoney(1270000)=¥12,700.00`）。

### 2) shadcn 基座（new-york / zinc，radix-ui barrel 包）

新增 `src/src/components/ui/`：`form.tsx`(react-hook-form 集成)、`dialog.tsx`、`drawer.tsx`(vaul)、`select.tsx`、`table.tsx`、`tabs.tsx`、`sonner.tsx`(Toaster)、`tooltip.tsx`、`separator.tsx`、`dropdown-menu.tsx`、`checkbox.tsx`、`textarea.tsx`。
- 均沿用既有风格：`radix-ui` barrel 命名空间导入、`#/lib/utils.ts` 的 `cn`、`data-slot` 属性。
- `sonner.tsx` 不依赖 next-themes：以 `<html>` 的 `light/dark` class（MutationObserver）同步主题。
- **响应式弹层范式**：`src/src/components/responsive-modal.tsx`（桌面 Dialog / 移动 Drawer，受控 open+onOpenChange）+ `src/src/hooks/use-media-query.ts`(`useIsDesktop`, SSR 安全)。
- **发放表单样板**：`src/src/components/payslip-form.tsx`（`PayslipFormModal`）= ResponsiveModal + react-hook-form + zod + 字段数组明细。**后续「新增/编辑」类表单照它来**。原 `index.tsx` 内联 IssueForm 已删除并替换。
- `<Toaster/>` 挂在 `app-shell.tsx`（全局 toast 出口）。

### 3) @dootask/tools 交互封装（前端侧，SSR 安全）

`src/src/lib/dootask.ts` 新增（动态 `import('@dootask/tools')`，微前端走原生、独立模式回退 sonner/window）：
- `toastSuccess/toastError/toastInfo`（→ `message*` / `sonner.toast`）
- `alertError({title,content})`（→ `modalError` / `toast.error`）
- `confirm({title,content})`（→ `modalConfirm` / `window.confirm`）；旧 `confirmDialog` 保留为其别名（向后兼容）。
- 全站已统一调用（index.tsx 的保存/删除反馈、payslip-form.tsx 的提交反馈）。

### 4) 通知后端基建（后续通知/提醒的底座，本阶段只打通 server 能力、未接 UI）

- `src/src/lib/settings.ts`：`sys_settings` 访问层（`getSetting/setSetting/getSettings/getBotConfig`，`SETTING_KEYS`）。机器人 token 持久化于此。
- `src/src/lib/dootask-server.ts` 参照 ref:crm 新增：
  - `ensureBot(operatorToken)`：复用同名/新建「工资条机器人」→ `/token` 轮询取机器人 token → 持久化 sys_settings → 之后命中配置直接返回。
  - `notifyUser(userid, text, operatorToken?)`：`ensureBot` → 机器人身份 `/api/dialog/open/user` 开私聊 → `/api/dialog/msg/sendtext`(md) 发文本。
  - `resolveUsers` 增强：操作人 token 缺失时回退机器人 token（无操作人场景）。
  - 连不上 `http://nginx`（本地/独立）全部 try/catch 优雅降级，**绝不抛错阻塞主流程**。

### 假设与决策（信息不足处的合理默认）

- 迁移策略选「重建表为 INTEGER」而非仅 ALTER 改值，使列类型真正为整数（任务允许二选一）。用列类型自检做幂等，未引入 `user_version`。
- 机器人默认名「工资条机器人」（crm 是「CRM机器人」）。
- `notifyUser` 发送**不带** `update_mark:'no'`（工资条通知需要让员工收到未读提醒；与 crm 任务群播报的「不打扰」语义不同）。
- 表单金额校验：正数、最多两位小数（`/^\d+(\.\d{1,2})?$/`）。
- toast 位置 `top-center`。

### 给下一阶段的提示

- **发新表单/弹层**：直接复用 `ResponsiveModal` + `payslip-form.tsx` 的 react-hook-form+zod 范式；金额输入元、提交 `yuanToCents`。
- **发通知**：在对应 server 路由里调 `notifyUser(userId, md文本, operatorToken)`；`operatorToken` 取请求头 `x-user-token`（首次需管理员 token 创建机器人）。可在「发放工资条」成功后接入「通知员工」。
- **昵称解析**：`resolveUsers(ids, token)` 已支持无操作人场景回退机器人 token。
- 新增设置项往 `SETTING_KEYS` 加键即可，sys_settings 表已就绪。
- 已装依赖：`sonner`、`vaul`、`react-hook-form`、`zod`、`@hookform/resolvers`。
- 校验入口：`cd src && pnpm build`。端到端可用 `node .output/server/index.mjs`（设 `PAYSLIP_DATA_DIR`、`PAYSLIP_ADMIN_USER_IDS`，带 `x-user-id` 头 curl）脱离宿主自测。

## 阶段1：工资项模板 + 发放表单套用 + 工资条状态机

本阶段 `cd src && pnpm build` 通过，并用构建产物起服务端到端验证（模板 CRUD/权限、状态机 draft→issued→revoked→重发、员工只见 issued、旧库补列迁移）。

### 1) 工资项模板（表 `salary_templates`）

- `src/src/lib/db.ts`：新增 `CREATE_TEMPLATES` 表 `salary_templates(id,name,items JSON,created_by,created_at,updated_at)`。
  - items 入库 JSON 键为 **`default_amount`（分，可空）**；出库 `parseTemplateItems` 映射为驼峰 `defaultAmount: number|null`，`serializeTemplateItems` 反向落库（`Math.round` 兜底，空/非法→null）。
  - CRUD：`listTemplates / getTemplate / createTemplate / updateTemplate / deleteTemplate`。
- 类型：`src/src/lib/types.ts` 新增 `SalaryTemplateItem`（`label,type,defaultAmount`）、`SalaryTemplate`、`SalaryTemplateInput`。
- 接口（均管理员，沿用 403 语义）：
  - `src/src/routes/api/salary-templates.ts`：GET 列表 / POST 新增。导出 **`parseTemplateInput()`** 做入参校验+规整（名必填、items 非空、类型合法、金额≥0 或空→null）。
  - `src/src/routes/api/salary-templates.$id.ts`：PUT 改 / DELETE 删（复用 `parseTemplateInput`，404 语义）。
- 管理 UI：`src/src/components/template-manager.tsx`（`TemplateManagerModal`）。**单弹层内列表↔编辑两态切换**（`editing` 状态：`null`=列表 / `undefined`=新建 / 模板=编辑），避免弹层嵌套。列表用 shadcn `Table`，编辑用 react-hook-form+zod+字段数组（模板金额可留空）。入口在首页右上「模板」按钮（仅管理员）。

### 2) 发放表单套用模板

- `src/src/components/payslip-form.tsx`：明细区右上加 `Select`「套用模板」（仅当有模板时显示），选中后 `useFieldArray.replace` 整体替换明细行（`defaultAmount` 分→元字符串，空则留空）。
- 表单 `open` 时拉 `/salary-templates` 填充下拉；拉取失败不阻塞发放。

### 3) 工资条状态机（payslips 增 `status` + `issued_at`）

- `db.ts`：`CREATE_PAYSLIPS` 加 `status TEXT NOT NULL DEFAULT 'issued'` + `issued_at TEXT`（draft 为 NULL）。
  - **旧库平滑升级**：`addColumnIfMissing()`（`PRAGMA table_info` 自检）补两列；再 `UPDATE ... SET issued_at=created_at WHERE status='issued' AND issued_at IS NULL` 回填（幂等）。已验证：旧库（无两列）启动后旧记录变 `issued` 且 `issued_at=created_at`，员工可见，无报错。
  - `upsertPayslip(input, createdBy, status='issued')`：第三参 `'draft'|'issued'`；SQL 内 `issued_at = CASE WHEN status='issued' THEN datetime('now') ELSE 保留/NULL`，故「修改后重发」会刷新发放时间。
  - 新增 `setPayslipStatus(id, status)`：PATCH 用，转 issued 刷新 `issued_at`。
  - `listPayslips(userId?)`：**传 userId（员工）只返回 `status='issued'`**；不传（管理员）返回全部状态。
  - 新增 `idx_payslips_status` 索引；seed 显式写 `status='issued', issued_at=datetime('now')`。
- 接口：
  - `routes/api/payslips.ts` POST：读 `body.status`（`draft|issued`，默认 issued）传入 `upsertPayslip`。
  - `routes/api/payslips.$id.ts`：**新增 PATCH**（管理员变更状态 `draft|issued|revoked`，404/403/400 语义齐全）；DELETE 保留。`idFromUrl` 提取末段 id。
- 类型：`Payslip` 加 `status: PayslipStatus`、`issuedAt: string|null`；`PayslipInput` 加 `status?: 'draft'|'issued'`；新增 `PayslipStatus` 联合类型。
- 首页 UI：`src/src/routes/index.tsx`
  - `PayslipFormModal` 升级为**新增+编辑两用**（新增 `payslip?` prop，编辑回填金额分→元；提交按钮分「保存草稿 / 发放（编辑态为重新发放）」两个意图，对应 status）。
  - 卡片管理员区改为 **`DropdownMenu`**（`AdminMenu`，按状态给动作）：draft/revoked→「发放/重新发放」、issued→「撤回」+「转为草稿」，恒有「编辑」「删除」。状态徽章按 `STATUS_META` 渲染（仅管理员可见状态徽章）。
  - 员工视角：服务端已过滤，列表/详情仅 issued，无任何写操作入口。

### 假设与决策

- 状态默认值：列默认 `'issued'`，兼容旧调用与旧数据（历史记录都曾对员工可见）。POST 不带 status 时按 issued。
- 「修改后重发」= 用同 (employee, period) 走 POST 覆盖（upsert）+ status=issued，会刷新 `issued_at`；这是 upsert 唯一键语义的自然结果。编辑表单里 employee/period 仍可改（改了即等于换记录键），与新增表单一致，未加锁。
- 模板金额可留空（null）→ 套用时该行金额为空待管理员逐行填；非空则预填。
- 额外提供「issued→转为草稿」动作（任务未要求但属状态机自然项，便于下架已发放条目而不丢数据）。
- 模板管理用「单弹层两态」而非嵌套弹层，规避 Dialog/Drawer 叠放在移动端的层级问题。

### 给下一阶段的提示

- **发通知接入点**：「发放/重发」成功后（`payslips.ts` POST status=issued 分支、或 `payslips.$id.ts` PATCH→issued）可调 `notifyUser(userId, md, operatorToken)` 通知员工「工资条已发放」；撤回时一般不通知。
- 模板/状态相关写接口均已是管理员 403 模型；新增动作沿用 `setPayslipStatus` / `parseTemplateInput` 即可。
- 端到端自测：起 `node .output/server/index.mjs`（设 `PAYSLIP_DATA_DIR`/`PAYSLIP_ADMIN_USER_IDS`），管理员头 `x-user-id:<adminId>`、员工头任意非管理员 id；POST `/api/payslips` 带 `status`，PATCH `/api/payslips/:id` 改状态，`/api/salary-templates*` 管模板。

## 阶段2：批量发放 + Excel/CSV 导入 + 员工匹配 + 批次视图

本阶段 `cd src && pnpm build` 通过（xlsx 已自动代码分割为独立懒加载 chunk），并用构建产物起服务端到端验证：
批量校验（直接 userId / 缺标识 / 邮箱独立模式降级）、批量提交（issued/draft、跨月）、批次列表与明细、撤回后批次计数实时变化、员工视角仍只见 issued、阶段1旧库（无 batch_id/无 batches 表）平滑升级。

### 解析库选型

- **SheetJS `xlsx`（^0.18.5，npm）**，.xlsx 与 .csv **同一库同一路径**（CSV 走 `XLSX.read(text,{type:'string'})`，xlsx 走 `{type:'array'}`）。
- **仅前端侧、动态 `import('xlsx')`**（见 `src/src/lib/import.ts` 的 `xlsx()`），只在上传/下载事件回调里加载 → 代码分割出主包、不进 SSR；构建产物里 `xlsx-*.js`（客户端 ~425KB）独立 chunk，服务端 `_libs/xlsx.mjs` 仅按需懒载、SSR 永不执行。
- CJS 互操作兜底：`(mod.default ?? mod)`。
- 选它而非「CSV 自写解析」：真 .xlsx 是 zip+XML 必须库；体积已靠懒加载消化，故未降级为 CSV-only。

### 导入列格式（首行表头，`lib/import.ts` 顶部注释为权威说明）

- **元信息列**（别名识别，忽略大小写/空格）：`用户ID|userid|user_id|id`→userId；`邮箱|email|电子邮箱`→email；`姓名|昵称|name|nickname`→name；`月份|period|工资月份`→YYYY-MM（缺省用弹层「默认月份」）；`备注|remark|note`→remark。
- **明细列**：其余每列表头即「明细项名」，单元格填**「元」**金额（小数可）。
  - 类型规则：列名以 `[扣]`/`(扣)`/`（扣）`/`【扣】` 结尾、或以 `-` 开头 → **扣除**；否则 **收入**。回读时剥掉标记得到纯项名。
  - 单元格空/0/非数字 → 该员工不含此项（允许各人明细不同）。
- 例：`用户ID,邮箱,姓名,月份,基本工资,绩效奖金,社保[扣],个税[扣],备注`
- 「下载导入模板」（CSV/XLSX 二选一，CSV 带 UTF-8 BOM）由当前列集生成；扣除列回写带 `[扣]` 后缀，保证下载的模板可被原样回读。`itemHeaderText()` 负责该编码。

### 员工匹配规则（`dootask-server.ts` 的 `resolveUserIdByKey`）

- 行内 **userId 优先**直接用；否则取 email、再否则 name，经主程序 `GET /api/users/search`（`keys.key`：含 `@`→邮箱模糊；否则昵称/拼音模糊）解析。
- **邮箱**：取忽略大小写**精确相等**项。**姓名**：取昵称**精确相等**项。命中 0 个→「未精确匹配」；命中 ≥2 个→「匹配到多个，请改用用户ID或邮箱」（避免误发）。
- 用调用方透传的 `x-user-token`（管理员 token）；缺 token / 连不上主程序（独立模式）→ `ok:false`，**该行标错不抛错**。同一请求内对相同 key 做 `newKeyCache()` 记忆，避免重复打主程序。
- 金额：导入/录入按**元**，校验与提交两侧统一 `yuanToCents` 转**分**存储（口径同阶段0）。

### 后端

- `lib/batch.ts`：`normalizeItems`（清洗明细：丢空名/非法金额/非法类型，取整为分）、`totalsOf`（算 gross/deduction/net）、`PERIOD_RE`。validate 与 commit 共用，保证「预览所见 = 实际入库」。
- 路由（均管理员 403）：
  - `POST /api/payslips/batch/validate`：**不写库**，逐行解析员工 + 校验 + 算合计，返回 `BatchValidatedRow[]`（`errors` 非空即该行无效，前端标红）。≤500 行/次。
  - `POST /api/payslips/batch`：先 `createBatch` 取 id，逐行 `upsertPayslip(input, admin, status, batchId)`（复用阶段1 状态机：`draft` 存草稿 / `issued` 直接发放），`setBatchTotal` 回填成功数。提交侧只认已解析的 `userId`（不再外呼），再做轻量校验后写入。
  - `GET /api/payslips/batch`：批次列表（含各状态实时计数）。`GET /api/payslips/batch/:batchId`：批次信息 + 各行工资条（当前状态 + 昵称）。
  - 路由静态段 `batch`/`batch/validate` 优先于动态 `payslips/$id`、`batch/$batchId`（TanStack 静态优先），已 `tsr generate` 注册、互不冲突。
- `db.ts`：
  - 新表 `payslip_batches(id,period,intent_status,total,created_by,created_at)`；`payslips` 加 **`batch_id`** 列（最近写入该条的批次，手动录入为 NULL）+ `idx_payslips_batch`。
  - 旧库升级：`addColumnIfMissing(payslips, batch_id)`（沿用阶段1 幂等模式）；`CREATE TABLE IF NOT EXISTS` 建批次表。已验证阶段1旧库平滑升级、旧记录 `batchId=null`、新批次可写、无报错。
  - `upsertPayslip` 第 4 参 `batchId`；`ON CONFLICT` 时 `batch_id = excluded.batch_id`——即**手动覆盖（batchId=null）会清掉该条原批次归属**（视为已脱离批次，符合「批次视图看当前状态」语义）。
  - `createBatch/setBatchTotal/listBatches/getBatch/getBatchRows/countsByBatch`。
- 类型：`Payslip` 加 `batchId`；新增 `PayslipBatch`、`BatchRowInput`、`BatchValidatedRow`、`BatchCommitRow`。

### 前端

- `lib/dootask.ts` 加 `pickUsers`（多选，语义同 `pickUser`，独立模式降级 prompt 逗号分隔 ID）。
- `components/batch-modal.tsx`（`BatchIssueModal`）：ResponsiveModal（`sm:max-w-5xl`）。工具条＝默认月份 + 套用模板 + 「选择员工」+「导入文件」+「下载导入模板」(CSV/XLSX 下拉)。**列集 = 模板列 ∪ 文件列**（`unionColumns` 按列名去重）。预览校验用 shadcn `Table`（每格元金额可编辑、月份可改、错误行 `bg-destructive/5` 标红、「校验」列出原因首条+title 全文）。「校验」→ validate；「保存草稿 / 发放」→ 先 `runValidate` 再提交**仅有效行**（有错误行二次确认跳过）。任意编辑使该行回到「待校验」。
- `components/batch-list.tsx`（`BatchListModal`）：单弹层两态（列表 ↔ 明细，仿 template-manager），列表显示月份/意图/行数/状态分布/时间，点开看各行工资条**当前状态**（撤回/删除实时反映）。
- `routes/index.tsx`：管理员头部加「批次」「批量发放」两按钮，挂 `BatchIssueModal`/`BatchListModal`，发放成功 `load()` 刷新。

### 假设与决策

- 校验/提交分两个端点：校验解析员工（外呼主程序），提交只认 userId（不再外呼，幂等更快、低风险）。提交侧仍轻量复校（不信任前端）。
- 批次绑定单一「目标月份」（`period`），但各行 period 仍可逐行不同（缺省用批次月份）——满足「按月查看批次」同时不强卡跨月录入。
- 单次上限 500 行。员工匹配「姓名」要求**昵称精确相等**且唯一，模糊命中一律判错，宁可让管理员改用 ID/邮箱也不误发。
- 未接「批量发放后通知员工」（阶段0/1 已备 `notifyUser`）：批量场景通知策略（逐条/汇总/限流）待产品确认，留作下一步；接入点为 `payslips.batch.ts` POST 的 `status==='issued'` 成功行。
- 批量发放暂未做「重发刷新通知」「按批次撤回」等批操作（单条仍走阶段1 的 PATCH/DELETE）；批次视图为只读回看。

### 给下一阶段的提示

- 批量通知：在 `payslips.batch.ts` 成功行循环后，对 issued 行汇总调 `notifyUser`（注意限流，操作人 token 取 `x-user-token`）。
- 「按批次撤回/删除」：可加 `PATCH/DELETE /api/payslips/batch/:id` 批量改 `batch_id` 命中行的状态（复用 `setPayslipStatus`）。
- 导入列若要支持「固定收入/扣除分区」或「百分比/公式」，在 `lib/import.ts` 的 `parseItemHeader` 扩展标记规则即可，前后端口径都走 items。

## 阶段3：发放通知 + 自定义模板 + 备注通知 + 查看提醒/催办

本阶段 `cd src && pnpm build` 通过，并用构建产物（独立模式，连不上 `http://nginx`）端到端验证：发放通知降级留痕、模板 GET/PUT、权限 403、查看回写、unviewed 清单随查看实时减少、备注追加+通知降级、催办降级、重发清空 viewed_at。所有通知失败均不阻断主流程。

### 数据模型（`db.ts`，`payslips` 加三列）

- `notify_status TEXT`（NULL 未通知 / `sent` / `failed`）、`notified_at TEXT`、`viewed_at TEXT`（NULL=未查看）。旧库走 `addColumnIfMissing` 幂等补列（沿用阶段1/2 模式，已验证）。
- 新函数：`markNotified(id,'sent'|'failed')`、`markViewed(id,userId)`（仅 issued+本人+未查看时写一次，返回当前 viewedAt；非本人返回 null）、`updatePayslipRemark(id,remark)`、`listUnviewedPayslips()`（issued 且 viewed_at IS NULL）。
- **重发清空 viewed_at**：`upsertPayslip` 的 `ON CONFLICT` 与 `setPayslipStatus` 在 `status='issued'` 时把 `viewed_at` 置 NULL——重发视为新版本，员工需重新查看，未查看清单对重发条目仍有效（已验证）。`notify_status` 不在 DB 层重置，由发送后的 `markNotified` 覆盖。

### 通知渲染与发送（`lib/notify.ts`，服务端，复用阶段0 基建）

- 底座是阶段0 的 `dootask-server.notifyUser`（机器人私信，独立模式优雅降级返回 false）。本层只做「渲染 + 发送 + 留痕」：
  - `renderTemplate(tpl,vars)`：`{key}` 占位替换，未知占位原样保留。`buildVars(p,nickname)`：金额走 `format.ts` 的 `formatMoney`（¥元）、月份 `formatPeriod`。
  - `DEFAULT_NOTIFY_TEMPLATE` + `PLACEHOLDERS`（`{nickname}{period}{gross}{deduction}{net}{remark}`）。`getNotifyTemplate/setNotifyTemplate`（存 `sys_settings`，key `notify_template`；空或等于默认则清键回落默认）。
  - 每条消息固定追加「打开入口」尾注 `APP_ENTRY`＝`👉 [点此查看工资条](/apps/payslip)`（不进可编辑模板，保证入口恒在）。
  - 三个发送器都「发送→`markNotified`→返回 bool」：`notifyPayslipIssued`（发放/重发）、`notifyPayslipRemark`（备注，固定文案，只展示本次追加内容）、`notifyPayslipReminder`（催办，固定文案）。`nicknamesOf(ids,token)` 批量取昵称（包 `resolveUsers`）。
- **不能被前端 import**：本文件链到 `db`/`better-sqlite3`。前端模板预览自带一份极简 render（`notify-template.tsx` 内 `render()` + 样例），不引服务端库。

### 接口（接通知 + 新端点）

- 发放/重发自动通知（status=issued 时）：`payslips.ts` POST、`payslips.$id.ts` PATCH→issued、`payslips.batch.ts` POST（成功 issued 行循环顺序发送、天然限流，返回里加 `notified` 计数）。一律 `await` 后再响应（保证 `notify_status` 落库；首次发通知含一次性建机器人+轮询 token，约数秒，之后快）。
- 新路由（id 在 `payslips` 段之后，故各文件用 `lastIndexOf('payslips')+1` 取 id，而非取末段）：
  - `POST /api/payslips/$id/view`：员工回写 viewed（任意登录用户，`markViewed` 内含本人校验，非本人静默）。
  - `POST /api/payslips/$id/remind`：管理员催办（仅 issued）。
  - `POST /api/payslips/$id/note`：管理员 `{remark,append=true,notify}` 追加/替换备注 + 可选私信。
  - `GET /api/payslips/unviewed`：管理员未查看清单（附昵称）。静态段优先于 `$id`（同 batch）。
  - `GET|PUT /api/settings/notify-template`：管理员读/写模板（PUT 上限 4000 字）。

### 前端

- `components/notify-template.tsx`（`NotifyTemplateModal`）：左 Textarea 编辑、右实时预览（点变量徽章插入、可「恢复默认」）。
- `components/note-modal.tsx`（`RemarkNoteModal`）：受控于 `payslip:Payslip|null`，Textarea + `Checkbox`「通知员工」（默认勾选），追加到原备注末尾。
- `components/unviewed-list.tsx`（`UnviewedModal`）：shadcn Table 列未查看条目 + 每行「催办」+「一键催办」（顺序发、单条失败不打断）。
- `routes/index.tsx`：头部加「未查看 / 通知模板」按钮；挂三个新弹层（`noting` 状态托 RemarkNoteModal）。`PayslipCard` 展开时若 `!isAdmin && issued && !viewedAt` 触发一次 `/view` 回写（`viewReported` 防重复，失败不影响浏览）；管理员视角加「已查看/未查看」徽章；`AdminMenu` 加「催办（未查看时）」「备注 / 通知」项。

### 假设与决策

- 发放/重发**默认自动通知**（task1 未要求开关）；备注通知有显式勾选（task3），默认勾选。撤回/转草稿不通知。
- 通知**同步 await**：换取 `notify_status` 准确落库 + 列表刷新即见状态；代价是首次建机器人那次请求慢数秒，批量大时整体偏慢（顺序发）。若日后要快，可改 fire-and-forget + 状态轮询。
- 「打开入口」用 markdown 链接 `/apps/payslip` 固定尾注；DooTask 私信内能否直接跳转未在独立模式验证，退一步也是可读文本。
- 备注「追加」语义：默认拼到原 remark 后（保留历史）；通知里只发本次追加内容。`append=false` 可整体替换。
- 重发清空 viewed_at（见数据模型）；notify_status 由发送结果覆盖，未单独重置。
- 催办不限「未查看」（任意 issued 可催），未查看只是清单/菜单的筛选口径。

### 给下一阶段的提示

- 多模板：现仅发放模板可编辑；备注/催办为固定文案。要可编辑就照 `notify_template` 再加 `SETTING_KEYS` 键 + `lib/notify` 对应 getter/默认值 + 端点。
- 通知历史/审计：当前只在 `payslips` 留「最近一次」`notify_status/notified_at`。需要多次留痕可加 `notify_logs` 表。
- 性能：批量发放通知顺序 await，大批量可在 `lib/notify` 加并发上限/节流，或拆后台队列。

## 阶段4：工资条定时发放（scheduled 状态 + Nitro scheduledTasks 调度）

本阶段 `cd src && pnpm build` 通过（croner.mjs + `_tasks/scheduled-issue.mjs` 已打进 `.output/server`，确认调度器入了构建），并用构建产物起 node-server 端到端验证：
单条/批量「定时发放」写入 scheduled + scheduled_at(UTC)；过去时间被拒（400）；员工看不到 scheduled；GET /payslips/scheduled 列出；**回填 scheduled_at 为过去后，每分钟调度任务自动把该条转 issued + 写 issued_at + 触发发放通知**；立即发放/取消（PATCH issued/draft）清空 scheduled_at。

### 新状态：scheduled（draft 与 issued 之间的「待自动发放」态）

- `types.ts`：`PayslipStatus` 增 `'scheduled'`；`Payslip` 增 `scheduledAt: string|null`（UTC `'YYYY-MM-DD HH:MM:SS'`，仅 scheduled 有值）；`PayslipInput` 增 `scheduledAt?`。
- 可见性沿用阶段1：`listPayslips(userId)` 仍只给员工 `status='issued'`，**scheduled 对员工不可见**（到期转 issued 后才可见）。
- `PayslipBatch.counts` 增 `scheduled` 计数（批次视图 batch-list 同步展示「定时 N」），否则定时批次计数会漏。

### 数据模型（`db.ts`，`payslips` 加 `scheduled_at` 列）

- `CREATE_PAYSLIPS` 加 `scheduled_at TEXT` + 旧库 `addColumnIfMissing(payslips, scheduled_at)`（沿用阶段1/2/3 幂等补列）+ `idx_payslips_scheduled`。
- `upsertPayslip` 第 5 参 `scheduledAt:string|null`（ISO 入参）：INSERT 时 `scheduled_at = CASE WHEN @status='scheduled' THEN datetime(@scheduled_at) ELSE NULL`（`datetime()` 把 ISO 规整为 UTC 存储）；ON CONFLICT 用 `scheduled_at = excluded.scheduled_at`（**转出 scheduled 即自动清空**）。`viewed_at` 清空条件扩为 `excluded.status IN ('issued','scheduled')`（定时＝新版本，需重看）。
- `setPayslipStatus` 增 `scheduled_at = NULL`：故 **PATCH→draft 即「取消定时」、PATCH→issued 即「立即发放」**，无需新端点。
- 新增：`listDueScheduledPayslips()`（`status='scheduled' AND scheduled_at<=datetime('now')`，调度任务用）、`listScheduledPayslips()`（管理员清单，含未到期）、`issueScheduledPayslip(id)`（`WHERE id=? AND status='scheduled'` 才转 issued+写 issued_at+清 scheduled_at/viewed_at——**带状态守卫，防并发/重复发放**）。

### 调度（Nitro experimental tasks + scheduledTasks，参照 ref:crm follow-reminder）

- `src/vite.config.ts` 的 `nitro()` 加：`experimental:{tasks:true}` + `tasks['payslip:scheduled-issue']`(handler 指向 `./src/tasks/scheduled-issue.ts`) + `scheduledTasks:{'* * * * *':[...]}`（**每分钟**，≤60s 延迟）。node-server 预设启动即拉起 croner 跑调度（与 crm 同栈，已由构建产物验证生效）。
- `src/src/tasks/scheduled-issue.ts`：`defineTask`，调 `runScheduledIssue()`，仅 due>0 时打日志（避免空跑刷屏）。
- `src/src/lib/schedule-job.ts`：`runScheduledIssue()` = 扫到期 → 逐条 `issueScheduledPayslip` → `notifyPayslipIssued`。**无操作人 token**：`nicknamesOf(ids,null)` / `notifyUser(...,null)` 内部回退**机器人 token**（持久化在 SQLite sys_settings）。机器人未建/连不上则 markNotified('failed')，**状态照转 issued、不阻断**。

### 时区口径（关键）

- 存储一律 **UTC**（与 `datetime('now')` 同口径，比较才正确）。前端 `datetime-local` 取本地墙钟 → `localInputToISO()`(`new Date(v).toISOString()`) 转 UTC ISO 提交；服务端 `parseScheduledAt`（在 `lib/batch.ts`，无 DB 依赖，单/批两端共用）校验「晚于当前+60s」并归一 ISO；DB 用 `datetime(iso)` 落 UTC。
- 回显：`format.ts` 的 `formatDateTime(utc)` / `utcToLocalInput(utc)` 把库里 UTC（补 `Z`）按本地时区显示/回填输入框。

### 接口

- `POST /api/payslips`、`POST /api/payslips/batch`：`status` 增 `'scheduled'` 分支 + 读 `scheduledAt`，`parseScheduledAt` 校验后传 `upsertPayslip`。**scheduled 不在此刻通知**（到期由调度发）。批量 scheduled 整批共用一个时间。
- `GET /api/payslips/scheduled`（新，管理员，静态段优先于 `$id`，同 batch/unviewed）：列定时清单 + 昵称。
- 取消/立即发放复用既有 `PATCH /api/payslips/:id`（draft/issued）——靠 `setPayslipStatus` 清 scheduled_at，无新端点。

### 前端

- `payslip-form.tsx`：加 `datetime-local` 字段「定时发放时间（选填）」+ 第三个按钮「定时发放」（有值才启用）；submit 分支 `scheduled` 校验未来时间→提交 ISO。编辑回填 `utcToLocalInput`。
- `batch-modal.tsx`：工具条加「定时发放时间」`datetime-local` + 底部「定时发放」按钮；`commit('scheduled')` 整批带时间提交。
- `scheduled-list.tsx`（`ScheduledModal`，新）：管理员「定时」清单（员工/月份/实发/发放时间/操作），每行「立即发放」(PATCH issued)/「取消」(PATCH draft)。仿 unviewed-list。
- `index.tsx`：`STATUS_META` 加 `scheduled`（secondary 徽章）；卡片管理员视角 scheduled 显示发放时间徽章；`AdminMenu` 对 scheduled 给「立即发放」「取消定时」；头部加「定时」按钮挂 `ScheduledModal`。
- `batch-list.tsx`：`STATUS_META` 与 counts 展示补 scheduled（`Record<PayslipStatus>` 全键约束所致，必须补）。

### 假设与决策

- 调度频率选**每分钟**（任务允许每分钟/每5分钟）：扫描仅一条索引查询、成本低，换取最小发放延迟。
- 定时时间要求**晚于当前 +60s**：规避「定时即刻触发」歧义；想立即发就用「发放」。
- 「取消定时」语义 = 回 **draft**（未发放过，回草稿最自然，数据不丢），而非 revoked。
- 取消/立即发放**复用 PATCH** 而非新端点：`setPayslipStatus` 统一清 scheduled_at 后，draft=取消、issued=立即发放天然成立，少一个端点、少一份鉴权。
- 调度任务通知依赖**已持久化的机器人 token**（须先有管理员触发过一次通知/建过机器人）；否则 scheduled 仍按时转 issued，仅通知记 failed（符合「通知不阻断主流程」）。员工下次打开即见。
- scheduled 也参与 `viewed_at` 清空（视为新版本）；批量 scheduled 不在提交时通知（issuedSaved 只收 issued 行）。

### 给下一阶段的提示

- 每条可不同定时时间：单条表单已支持；批量目前整批一个时间，若要逐行不同可在 batch 行级加 scheduledAt 字段透传 `upsertPayslip` 第5参。
- 定时失败重试/补偿：当前到期即转 issued 一次性；通知失败仅留痕，可在 `schedule-job` 加重试或让催办覆盖。
- 调度可观测：`runScheduledIssue` 返回 `{due,issued,notified}`，需要面板可加 `GET` 暴露最近一次运行结果或落 `notify_logs`。

## 阶段5：员工侧体验（签收/签名 + 查看密码 + 水印）

本阶段 `cd src && pnpm build` 通过；并用构建产物（`.output/server`）起 node-server 端到端验证全部新端点：
员工无密码看真实金额 → 管理员设密码后员工被脱敏(net=0,locked) → 带正确密码头解锁 → verify 正确/错误分辨 → 员工签收(写 acknowledged_at/feedback/signature) → 重复签收被拒 → 管理员看到签收回执 → 签名仅本人/管理员可取(他人 403) → 重发(draft→issued)清空签收+签名+查看 → 重发后可再次签收 → 停用密码后员工恢复可见 → 非管理员设密码 403。`pnpm tsc --noEmit` 仅剩 1 处**既有**模板解析告警（`parseTemplateItems` 的类型断言，非本阶段引入）；新增代码 0 类型错误、ESLint 0 错。

### 1) 签收确认 + 反馈（acknowledged_at / feedback / signature）

- `payslips` 加三列：`acknowledged_at TEXT`（签收时间）、`feedback TEXT`（反馈意见）、`signature TEXT`（手写签名 PNG data URL，**base64 存库**，非文件——避免卷内路径/清理管理，签名图本就只几十 KB）。沿用阶段1/4 幂等补列 `addColumnIfMissing`。
- 「新版本需重新签收」与 viewed_at 同口径：`upsertPayslip` ON CONFLICT、`setPayslipStatus`(→issued)、`issueScheduledPayslip` 三处在清 `viewed_at` 的同时一并清 `acknowledged_at/feedback/signature`（发放/重发/到期发放＝新版本，旧签收作废）。已端到端验证重发后清空且可再签。
- `db.acknowledgePayslip(id,userId,feedback,signature)`：`WHERE id AND user_id AND status='issued' AND acknowledged_at IS NULL`——**带本人+状态+未签守卫，签一次**。`getPayslipSignature(id)` 单取签名图。
- `rowToPayslip` 暴露 `acknowledgedAt/feedback` 与派生 `hasSignature:!!signature`；**签名图本身不进列表**（避免大 base64 随列表外泄/膨胀），按需经 `GET /payslips/:id/signature` 取。
- `types.ts` `Payslip` 加 `acknowledgedAt/feedback/hasSignature` 及可选 `locked`。
- 端点：`POST /payslips/:id/ack`（员工本人，校验归属/issued/未签/签名格式 data:image/png;base64 + ≤600KB）；`GET /payslips/:id/signature`（本人或管理员，否则 403）。
- 管理员可见签收：**列表卡片**（issued 加「已签收」徽章；展开详情 `AckSection` 显示签收时间+反馈+「查看签名」）；**批次明细**（`batch-list` 新增「签收」列：已签收/未签收 + 反馈截断）。「某条/批次」两路口径都覆盖。

### 2) 手动签字确认（canvas 签名板，shadcn Dialog 承载）

- `components/signature-pad.tsx`：`<canvas>` 指针事件手写（高分屏按 devicePixelRatio 放大不糊、touchAction:none 防滚动），forwardRef 暴露 `toDataURL()/clear()/isEmpty()`；空白时不出图（`toDataURL` 返回 null）。
- `components/ack-modal.tsx`（`AckModal`）：ResponsiveModal（桌面 Dialog/移动 Drawer）承载签名板 + 反馈 Textarea；**签名必填**（「手动签字」），提交走 `/ack`，反馈选填。成功 `@dootask/tools messageSuccess`、失败 `modalError`。
- `components/signature-view.tsx`（`SignatureViewModal`）：按 payslipId 拉 `/signature` 展示签名图，本人/管理员通用。

### 3) 查看密码控制（策略：全局单一查看密码，哈希存储）

- **二选一选「全局查看密码」**（管理员设一个、全员通用），非按员工：全局只需一处设置/重置、零按员工维护成本，足以达成「随手瞥屏看不到金额、需主动输入」；按员工密码维护成本高收益低，故弃。
- `lib/view-password.ts`：`setViewPassword`（scrypt + 随机盐，存 `sys_settings.view_password_hash` 为 `saltHex:hashHex`，**明文绝不落库**）、`verifyViewPassword`（timingSafeEqual 防计时侧信道；未设密码＝放行）、`isViewPasswordSet`、`redactPayslip`。
- **服务端强制脱敏**（非纯前端遮挡）：`GET /payslips` 对非管理员，若已设密码且请求头 `x-view-password` 未带/不对 → 返回脱敏行（gross/deduction/net=0、items/remark/feedback 清空、`locked:true`）。管理员不受限。员工输入密码 → 前端缓存于 **sessionStorage** 并经 `x-view-password` 头随请求透传，服务端**逐请求**复核（与 `x-user-id` 同属轻量信任模型；scrypt 每请求一次，低频可接受）。
- 端点：`GET /view-password`(仅返 `{configured}` 布尔，绝不回哈希)、`PUT /view-password`(管理员设/重置/清除，空串=停用)、`POST /view-password/verify`(校验，供前端解锁门即时反馈)。
- 前端：`view-password-modal.tsx`（管理员设/重置/停用，两次输入校验、≥4 位）；`view-password-gate.tsx`（员工锁屏门：校验通过 `setViewPassword`+重拉）；`lib/api.ts` 加 `setViewPassword/getViewPassword`（sessionStorage）+ `authHeaders` 自动带 `x-view-password`。`index.tsx` 头部加「查看密码」按钮，列表 `rows.some(locked)` 时整体显示密码门。

### 4) 水印（共享组件，预留 PDF）

- `lib/watermark.ts`（**与阶段6 PDF 共享**）：`watermarkText(name,date)`→「机密 · 姓名 · 日期」；`watermarkSvgDataUrl(text,opts)`→ 旋转文字的平铺 SVG 瓦片 data URL，**既作 CSS background-image 平铺、也可直接嵌 PDF/canvas**，二者同源视觉一致；`today()` 兜底日期。
- `components/watermark.tsx`（`<Watermark name date>`）：覆盖在 `relative` 父容器上的 `absolute inset-0 pointer-events-none`（不拦点击）覆盖层。员工展开工资条详情时叠加（`!isAdmin` 才渲染；管理员视图不加）。

### 假设与决策

- 签名**存库 base64**（非文件存卷）：图小、省去 /app/data 路径与清理逻辑；列表只回 `hasSignature` 布尔、原图按需单取，控制 payload 与外泄面。
- 签名**必填**才能签收（贴合「手动签字确认」）；反馈选填。签收**一次性**（已签再签返 400，不覆盖）；要改可放开 `acknowledged_at IS NULL` 守卫并允许更新。
- 查看密码**服务端脱敏 + 逐请求校验**而非纯前端隐藏：金额真正不出现在未解锁响应里。代价是每次员工列表请求做一次 scrypt（低频可接受；要省可改「verify 一次发短时令牌」）。明文密码走 `x-view-password` 头，与现有 `x-user-id` 同信任级别（DooTask iframe + nginx 内网）。
- 密码缓存用 **sessionStorage**（仅当前会话，关页即失效，符合「首次查看需输入」）；密码哈希不可逆，忘记只能重置。
- 水印仅员工详情叠加；管理员看原始无遮挡。水印是「威慑型」非加密——截屏仍可见但带可溯源水印。

### 给下一阶段（阶段6 PDF 导出）的提示

- 直接复用 `lib/watermark.ts` 的 `watermarkSvgDataUrl(watermarkText(name,date))`：作为 PDF 背景平铺即与页面同款水印。
- PDF 导出涉及金额，需同样过查看密码门：导出端点应校验 `x-view-password`（员工侧）或仅允许已解锁/管理员导出。
- 签收回执（签名图 + 时间 + 反馈）可一并渲进 PDF：签名图就是 `getPayslipSignature` 的 data URL，可直接 `<img>` 进 PDF 模板。
- 若要「签收提醒」：可仿催办，对 issued 且 `acknowledged_at IS NULL` 的发提醒（现有「未查看」催办与「未签收」是两个口径，可各加一份清单/文案）。

## 阶段6：统计看板 + 人力成本预警 + 四类导出（PDF/CSV/打印，统一带阶段5 水印）

本阶段 `cd src && pnpm build` 通过（jspdf/html2canvas 已作为按需 chunk 进构建，未进 SSR 同步图），`pnpm tsc --noEmit` 仅剩阶段5 已记录的 1 处既有告警（db.ts `parseTemplateItems` 类型断言），新增代码 0 类型错误、ESLint 0 错。**用 `pnpm dev` 起真实浏览器（Playwright）端到端验证**：看板 KPI/环比/分布正确；四类导出 + 单条工资条 PDF + 打印均生成有效 blob 并触发下载；银行 CSV 列与金额正确；设低阈值后红色预警横幅按月列出超限；cost 端点 GET/PUT/权限/持久化/校验（400/403）全部正确。

> 注：本地裸跑 `node .output/server`（无 nginx）会因缺前缀剥离导致 `/apps/payslip/assets/*` 404，**UI 验证须用 `pnpm dev`**（vite 带 base 前缀）；node-server 仅适合验证 API。

### 架构取舍：统计与导出「全客户端」，仅加一个设置端点

- **统计无新端点**：管理员的 `GET /payslips` 本就返回全量全状态工资条，故月度汇总/人数/应发·扣除·实发/明细分布/环比全部在客户端用 `lib/stats.ts`（纯函数，无 DB/window）从 `rows` 现算。员工拿到的 rows 只含本人 issued，统计自然只覆盖本人（员工侧也不开看板）。
- **导出走纯客户端 blob 直链下载**，不用 `@dootask/tools` 的 `downloadUrl`：`downloadUrl` 会**以新窗口打开 URL 并自动附加主程序 token**，不会带本插件的 `x-user-id`/`x-view-password` 头，无法用于鉴权后的私有数据。改用 `lib/download.ts` 的 `triggerDownload`（`a[download]` + ObjectURL，同 `lib/import.ts` 既有写法）。数据已由鉴权过的 `api()` 取回（员工侧已过查看密码门、解锁后的真实金额），导出复用这份数据，**无需新导出端点、无需二次鉴权**。
- 唯一新端点 `GET|PUT /api/settings/cost`（`settings.cost.ts` + `lib/cost.ts`）：存「月总成本上限/单人实发上限（分）+ 企业抬头」于 `sys_settings`（新键 `cost_total_limit_cents`/`cost_perperson_limit_cents`/`company_name`，见 `SETTING_KEYS`）。GET 对非管理员只回 `companyName`（薪资证明需要）、阈值置 null；PUT 仅管理员，金额 <0 或非数 →400，企业抬头 >100 字 →400。

### 1) 统计看板（`components/stats-dashboard.tsx` + `lib/stats.ts`）

- `summarizeByPeriod(rows)`：按月聚合 issued → `{count, headcount(去重人数), grossTotal, deductionTotal, netTotal, items[]}`，period 降序；`items` 为明细项分布（按 `type:label` 归并、取金额绝对值求和，降序）。
- `deltaForPeriod`：当期 vs **上一个有数据的月份**（非自然上月）求环比百分比 + 人数绝对差；上月为 0 或无上月 → null（显示「无环比」）。
- UI：月份按钮切换 → KPI 卡（人数/条数/应发/扣除/实发/人均实发，金额卡带环比箭头徽章）+ **手写 div 进度条**呈现明细项分布（不引 recharts，规避 SSR/额外依赖）+ 预警横幅 + 三个导出按钮。

### 2) 人力成本预警

- 口径（**关键假设**）：**月总成本 = 当月「应发合计」(gross sum)**（人力成本以应发计；未含雇主侧社保/公积金，数据模型无此项）；**单人上限 = 单人当月「实发合计」(net sum，同一人多条累加)**。两项独立、留空即停用该项。
- `evaluateBreach`/`evaluateAllBreaches`（`lib/stats.ts`，纯函数）：超阈值返回 `CostBreach{totalBreach, totalCents, perPerson[]}`。
- 提示两路：**看板**内红色块（当期明细）+ **主页顶部红色横幅**（全量超阈月份，常驻 `badge 标红`，含「打开看板」链接）；**发放时**＝发放/批量后 `onSaved→load()` 重算，对「相对上一轮新出现」的超阈月份弹一次 `alertError`(modalError)（`prevBreachKeys` ref 去重，避免每次刷屏）。

### 3) 四类导出（统一带阶段5 水印；`lib/export-doc.ts` 构造 HTML → `lib/pdf.ts` 出 PDF/打印，`lib/exporters.ts` 门面）

- **PDF 方案 = html2canvas 截图 + jsPDF 分页**（A4，按图高切多页）。选它而非 jsPDF 直接写文字：**jsPDF 内置字体不支持中文**（会乱码/空白），html2canvas 把 DOM 光栅化用系统中文字体渲染，无需嵌字体。代价：PDF 为图片（文字不可选）、体积偏大（实测单页 100~150KB），可接受。
- **渲染隔离用隐藏 iframe(srcdoc)**：Tailwind v4 preflight 给主文档注入 **oklch** 颜色变量，html2canvas 解析 oklch 会**抛错**；故 `export-doc` 的 HTML 自带 `<style>`、**配色全用 hex**，在干净 iframe 文档内渲染，彻底规避。`pdf.ts` 的 `withRenderedDoc` 建隐藏 iframe→等 load→`html2canvas(el)`（经 `el.ownerDocument` 取样式）。
- **水印**：复用阶段5 `watermarkSvgDataUrl(watermarkText(name))` 作整页平铺背景（`.ps-wm` 覆盖层），与页面端同款。四类里三类 PDF/打印都带；CSV 无法带水印（纯表格）。水印名：单条/整月用员工姓名（管理员导他人用其 `employeeName`）、凭证用公司名、证明用员工名。
- 库为**事件回调内动态 import**（`html2canvas`/`jspdf`/`xlsx`），SSR 阶段不触达、不进主包。

具体四类：
- **① 单条/整月工资条 PDF + 打印**：单条在工资条卡片展开后「导出 PDF / 打印」（员工本人 + 管理员，issued 才显示；管理员对任意状态也显示）；整月在看板「整月工资条 PDF」（管理员，按当月所有 issued 渲染、每条带姓名）。打印用 `printHtml`（隐藏 iframe→`contentWindow.print()`，只打印该文档，规避 iframe 沙箱弹窗限制）。
- **② 银行报盘 CSV**（`lib/export-bank.ts`，看板「银行报盘 CSV」，管理员）：列 `序号/员工姓名/员工ID/银行账号/开户行/币种/实发金额(元)/月份/备注`。**银行账号、开户行 = 占位空列**（数据模型未采集，见下「占位字段假设」）。`币种` 固定 `CNY`。**金额输出为「元」两位小数**（`centsToYuan(net).toFixed(2)`，内部仍按分），不带千分位/货币符（便于银行系统解析）。xlsx `sheet_to_csv` + UTF-8 BOM（Excel 中文不乱码）。实测输出：`...,12700.00,2026-06,...`。
- **③ 企业发薪凭证 PDF**（`buildVoucherDoc`，看板「发薪凭证 PDF」，管理员）：整月汇总——公司抬头 + 人数/条数/应发·扣除·实发合计 + 明细项汇总表（项目/类型/笔数/金额合计）+ 制表日期 + 制表/审核签字位 + 「财务专用章/公司公章」盖章位（虚线框占位）。
- **④ 员工薪资证明 PDF**（`buildCertDoc` + `components/salary-cert.tsx`，主页「薪资证明」按钮）：**员工可开本人**（rows 仅本人 issued）/ **管理员可选任一已发放员工**。取该员工最近 **≤12 个月** issued，正文「兹证明 X … 月平均应发 ¥…、月平均实发 ¥…」+ 抬头 + 盖章位占位 + 日期。

### 占位字段与抬头假设（务必知悉）

- **银行账号 / 开户行**：本插件 `payslips` 表**不采集**，银行报盘 CSV 中输出为空列占位。落地代发前需人工补全，或后续给员工加「银行信息」档案（新表/字段）后回填。
- **企业抬头（公司名称）**：来自 `sys_settings.company_name`（看板设置里填）；**留空回落占位「【公司名称】」**。凭证/证明的公章、财务章、制表/审核签字均为**视觉占位**（虚线框/下划线），非真实电子签章。
- **薪资证明取数**：默认最近 ≤12 个月平均；月平均应发/实发按所取月份算术平均（四舍五入到分）。期间若有缺月（未发放），按实际有记录的月份计，不补零。
- **金额口径**：导出/统计**全程按分计算**，仅展示/CSV 层 ÷100；CSV 输出纯数值「元」两位小数，PDF/看板用 `formatMoney`（¥千分位）。
- **环比**：对「上一个有数据的月份」而非自然上月（数据可能跳月）。

### 给后续的提示

- 银行报盘要支持具体银行模板（招行/工行等定长/定列格式）：在 `export-bank.ts` 加 format 参数 + 各行映射；账号/开户行需先有员工银行档案。
- 凭证/证明要真实盖章：可在设置里上传印章图（base64，仿签名存法）嵌进 `<img>`；抬头同理可加 logo。
- 大体量整月导出：当前 html2canvas 一次性渲染整月所有条目，几十人内顺畅；上百人建议分页分批或改服务端 PDF（但中文需嵌字体）。
- 看板要更丰富图表（趋势折线/占比饼）：现为手写 div 条，可换 recharts，但需 `ssr:false`/客户端门控（图表库勿在 SSR 碰 window）。

## 阶段7：最终验收（集成校验 + 文档 + 镜像）

本阶段不新增功能，只做跨阶段集成校验、文档同步、镜像构建验证。**不安装、不部署、不 commit**。

### 校验结果（全绿）

- `cd src && pnpm build` ✅ 通过（已多次复跑；调度器 `_tasks/scheduled-issue.mjs`、croner、xlsx/jspdf/html2canvas 懒载 chunk 均入构建）。
- `pnpm tsc --noEmit` ✅ 0 错（修掉了阶段5/6 一直记录的 db.ts `parseTemplateItems` 类型断言告警，见下）。
- `pnpm lint` ✅ 0 错 0 警（此前 48 错 2 警，处理见下）。
- **镜像** `docker build` ✅ 成功：`dootask/payslip:0.1.0`（302MB）。并用容器**冒烟测试**：`docker run` 起容器 → 日志正常监听 3000 → `GET /api/ping`/`/api/me`/`/api/payslips` 均正确返回（验证 better-sqlite3 原生模块在 slim runner 内可用、种子数据按分返回 gross=1500000=¥15,000.00、管理员身份判定正确）。

### 集成自洽核对（代码层走查）

- **路由**：`routeTree.gen.ts` 注册 20 个 API 路由，静态段（`scheduled`/`unviewed`/`batch`/`batch/validate`）优先于动态 `$id`，无冲突。
- **前后端端点对齐**：逐一核对所有 `api()` 调用点（index.tsx + 13 个组件）→ 路径与 HTTP 方法全部命中已注册路由的对应 handler（GET/POST/PUT/PATCH/DELETE 一一对应）。
- **basePath** `/apps/payslip` 五处一致：vite `base`、router `basepath`、nginx 两 location、config.yml `menu_items.url`、前端走 router 自动前缀。
- **主页装配**：`index.tsx` 挂全部 15 个弹层（管理员 13 + 通用 2：签收/签名/薪资证明），所有 import 均被使用（`noUnusedLocals` + lint 保证无死导出/导入）。
- **主要用户流程代码自洽**：员工查看（服务端只返 issued + 查看密码脱敏 + 展开回写 viewed）/ 签收（本人+issued+未签守卫，重发清空）/ 管理员发放（单条/批量/定时三态共用 upsert 状态机 + 通知）/ 批次回看 / 通知与催办（机器人降级不阻断）/ 导出（纯客户端复用已鉴权数据，无新端点）—— 各环节调用链闭合。
- **镜像隔离**：`data/` 在 `.dockerignore`+`.gitignore`，本地 dev 库 `src/data/payslip.db*` 不入镜像、不入 git；运行时数据走卷 `/app/data`。

### 本阶段改动

1. **db.ts `parseTemplateItems`**（阶段5/6 遗留 tsc 告警）：把 `.map` 内对 `default_amount` 的二次类型断言改为先取 `const da = (x as {default_amount?: unknown}).default_amount` 再 `typeof` 收窄 → 消除 TS2352，行为不变。
2. **Lint（48 错 2 警 → 0）**：
   - `pnpm lint --fix` 自动修了多余类型断言、`import/consistent-type-specifier-style`、无用 eslint-disable 指令等；其中误删了 `batch-modal.tsx` 一处**实为必要**的字面量断言 → 手动以 `'error' as const`/`'ok' as const` 恢复（保证 `RowState.status` 字面量类型）。
   - `import.ts`：`as typeof import('xlsx')` 改为顶层 `import type * as XLSXModule` + `as typeof XLSXModule`（`consistent-type-imports`）。
   - `dootask-server.ts`：`resolveUserIdByKey` 的 `cache?` 形参重命名 `keyCache`，消除与模块级 `cache` 的 `no-shadow`。
   - **`@typescript-eslint/no-unnecessary-condition` 整库关闭**（eslint.config.js，附注释）：剩余约 40 错全来自该规则。本插件大量对**运行时不可信数据**做防御式校验——解析请求 JSON、按 key 取 Record/数组（`counts.draft ?? 0`、`wb.Sheets[name]`、`aoa[0]`、`names[id]?.x`）。TS 未开 `noUncheckedIndexedAccess` 时把这些索引访问当作「必有值」，于是该规则把**真正需要的运行时守卫**误报为多余（删掉反而引入 NaN/undefined bug，已逐点确认 `counts`/`Sheets`/`aoa` 等守卫确属必要）。实测开 `noUncheckedIndexedAccess` 会另生 ~18 处 strict-index 报错，属扩大改动面、超出本阶段范围，故不开；转而关闭这条**风格**规则、保留防御守卫。这是唯一「为过 lint 而调规则」的项，已在配置与本节双记。

### 完整功能清单（员工 / 管理员）

**员工**：查看本人已发放工资条（明细+实发，按月倒序）｜展开自动回写查看回执｜手写签名签收 + 反馈（重发需重签）｜查看密码解锁（服务端脱敏）｜详情水印（机密·姓名·日期）｜导出本人工资条 PDF / 打印 / 薪资证明 PDF｜机器人通知（发放/备注/催办）。

**管理员**：发放单条（应发/扣除/明细/备注，草稿·发放·定时三态）｜工资项模板 CRUD + 套用｜状态机（草稿→发放→撤回 + 重发/转草稿）｜定时发放（每分钟调度自动转发放+通知，可立即/取消）｜批量发放（Excel/CSV 导入、模板下载、按 ID/邮箱/姓名匹配、逐行预览校验 ≤500 行、草稿/发放/定时）｜批次列表与明细（实时状态计数+签收）｜通知模板编辑｜备注+通知｜催办 + 未查看清单一键催办｜查看密码设/重置/停用（scrypt 哈希）｜签收回执查看（签名/时间/反馈）｜统计看板（KPI/环比/明细分布）｜人力成本预警（月总+单人，横幅/看板/发放后弹窗）｜导出（单/整月工资条 PDF+打印、银行报盘 CSV、发薪凭证 PDF、薪资证明 PDF）｜看板设置（公司抬头/阈值）。

### 已知限制

- 银行报盘 CSV 的**银行账号/开户行为空占位列**（数据模型未采集），代发前需人工补全或后续加员工银行档案。
- 凭证/证明的公司抬头取 `sys_settings.company_name`（留空回落占位）；公章/财务章/签字位均为**视觉占位**，非真实电子签章。
- 查看密码为**全局单一**密码、会话缓存、仅存哈希，忘记只能重置；每次员工列表请求做一次 scrypt（低频可接受）。
- 通知/定时发放**依赖机器人 token**（管理员首次触发通知时建机器人）；连不上主程序（独立模式）时发放照常、通知记 failed、不阻断。
- 批量发放通知**顺序 await**（天然限流），上百条偏慢；整月 PDF 由 html2canvas 一次性光栅化，几十人内顺畅、上百人建议分批。
- PDF 为图片（文字不可选、体积偏大），因 jsPDF 内置字体不支持中文而采用 html2canvas 截图方案。

### 待用户确认 / 细化项

- **银行报盘格式**：是否需要特定银行（招行/工行等）的定列/定长模板？账号/开户行数据从何而来（新增员工银行档案表？）。
- **凭证 / 薪资证明抬头与盖章**：公司全称、是否上传公章/财务章图片嵌入、薪资证明取数口径（当前默认最近 ≤12 个月算术平均、缺月不补零）。
- **查看密码策略**：维持全局单一密码，还是改按员工 / 加有效期 / 解锁后发短时令牌（省 scrypt）？最小长度当前 ≥4 位。
- **定时调度频率**：当前每分钟扫描（最小延迟）。是否够用，或改 5 分钟降频。
- **通知策略**：批量发放是否要改为汇总/异步队列；撤回/转草稿当前不通知是否符合预期。
- **数据采集**：是否需要员工银行卡/身份等档案字段以支撑真实代发与更完整凭证。
