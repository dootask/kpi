---
id: insurance-howto-estimate-settlement-receipt
locale: zh
feature: estimate-settlement-receipt-conservation
related_tools:
  - previewInsuranceRecovery
  - getInsuranceClaim
  - getInsuranceMetrics
last_verified: 2026-12-29
---

# 透明估赔、双人核赔占额与分批到账核验守恒

## 角色前提
- 经办人可试算估赔与录入草稿；独立复核人负责双人核赔确认与占额；财务核验人负责分批到账核验与退回审批。

## 计算与守恒规则
1. **透明估赔**：默认公式 `max(0, 符合范围损失 − 固定免赔) × 赔付比例`，再受每次事故、分项及保单期累计剩余额度封顶。示例：仓库水损 `SG-2027-004` 损失 50,000、免赔 1,000、比例 80% 得 39,200，受保单累计剩余 30,000 封顶输出 30,000，标注「估算待保险人核定」，**绝不占额、绝不生成到账**。
2. **人工核赔边界**：当险别存在模板无法表达的复杂免赔顺序（如阶梯共保）时，系统输出 `manual_assessment_required: true` 且 `estimated_minor: null`，拒绝给假精确数字。
3. **双人确认原子占额**：核赔确认要求复核人与起草人不同并附保险人正式文件，在事务内原子检查剩余额度。若外部核赔超本地剩余额度，系统保留该外部事实并转入 `pending_limit_exception`，绝不篡改保单上限。
4. **分批到账与应收守恒**：`核赔应收余额 = 已确认核赔净额 − 已核验赔款净到账 − 批准减免额`。到账核验仅结清应收，**绝不重复占用保单限额**；理赔费与赔款分列互不冲抵；同一银行来源键 `source_key` 唯一防重。

## 输入示例与预期
- 输入：调用 `previewInsuranceRecovery`，参数 `id: "clm_sg2027_004"`。
- 预期：返回 `before_cap_minor: 3920000`、`estimated_minor: 3000000`、`binding_cap_reason: "aggregate_limit"` 及「估算待保险人核定」免责声明。

## 失败与恢复
- 核赔并发确认超额返回 `409 LIMIT_EXCEEDED_EXCEPTION`，应先核对是否遗漏批单调额或跨期归属。
- 重复银行来源键返回 `409 DUPLICATE_RECEIPT_SOURCE_KEY`，防止重复计款。

## 禁止行为与脱敏反例
- 禁止 AI 助手代为确认核赔、占额或核验到账；禁止用退回冲回自动回补保单已占额度。
- 脱敏反例：银行回单仅保存脱敏流水号与来源键（如 `BANK-20270316-004-A`），不暴露完整企业网银凭证。
