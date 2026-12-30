---
id: sop-howto-author-version-zh
locale: zh
feature: author-version
related_tools:
  - createProcedureVersionDraft
  - validateProcedure
last_verified: 2026-12-29
---

# 编排步骤、校验分支与创建重大变更版本

## 角色前提
- 需具备「流程负责人（procedure_owner）」权限方可创建版本草稿与编辑步骤。
- 提交审核后，必须由与编写作者不同的「审核发布人（version_publisher）」独立审批与发布。

## 操作步骤
1. 调用 `createProcedureVersionDraft` 从当前生效版本复制出新草稿（例如将 `SOP-KD-001` v1 复制为 v2，`changeLevel = major`）。
2. 在草稿步骤编辑器或 CSV 步骤模板中调整步骤内容（如将器具消毒接触时间由 3 分钟改为 5 分钟），并配置串行/并行前置连线与有限条件分支（例如 `temp_c` 超出 0–4℃ 时进入异常处置并暂停开店）。
3. 调用 `validateProcedure` 执行发布前 DAG 校验：检查环路（如 `A → B → A`）、孤立不可达步骤及未配置责任岗位的关键步骤。
4. 校验通过后由作者经 UI 提交审核，再由独立审核发布人核对差异并发布定时或即时生效。

## 示例输入与预期
- **输入**：`createProcedureVersionDraft(id="proc-kd-001", changeLevel="major", changeSummary="消毒接触时间 3 分钟改 5 分钟")`，随后调用 `validateProcedure`。
- **预期**：`validateProcedure` 返回 `valid: true` 及拓扑执行序列；若存在环路则返回 `CYCLE_DETECTED` 与具体环路径。

## 失败恢复
- 返回 `CYCLE_DETECTED`：根据 `cyclePath` 拆断反向连线后重新保存。
- 返回 `CRITICAL_MISSING_ROLE`：为关键步骤补齐责任岗位 `roleKey`。
- 返回 `409 ACTIVE_DRAFT_EXISTS`：先提交或删除已有未发布草稿再新建版本。

## 禁止行为与脱敏反例
- **禁止**：作者本人批准自己提交的 SOP 版本；在条件表达式中嵌入任意脚本代码；AI 直接执行提交审核、审批或发布操作。
- **反例**：某流程负责人误将步骤 B 连回步骤 A 形成死循环，系统在保存阶段即拦截并指明 `A -> B -> A` 环路径。
