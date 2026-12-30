---
id: insurance-howto-documents-and-deadlines
locale: zh
feature: documents-supplements-deadlines
related_tools:
  - previewClaimSubmission
  - listClaimDeadlines
  - getInsuranceClaim
last_verified: 2026-12-29
---

# 理赔材料版本、提交回执与时区人工核验期限

## 角色前提
- 材料提交人与经办人负责准备材料修订版与提交回执；独立复核人负责材料核验与期限复核。

## 操作步骤
1. **按模板补齐必需材料**：查看险别材料清单（如财产险的索赔申请书、现场照片、损失清单、原因证明），每次补件上传都会生成递增修订号（v1 → v2 → v3）。
2. **提交前预检**：调用 `previewClaimSubmission` 检查缺失项、权限范围与已核验（`checked`）材料清单。
3. **冻结提交回执**：在界面确认登记提交回执，系统永久冻结该次提交的精确材料版本清单；后续补件修订版绝不覆盖既往已提交清单。
4. **管理人工核验期限**：调用 `listClaimDeadlines` 检查所有待履约、延期留痕与逾期期限，每条倒计时明确展示 `timezone`（如 `Asia/Shanghai`）、`rule_basis`（条款或补件函依据）及 `last_verified_on`（最近人工核验日）。延期始终保留 `original_due_at`。

## 输入示例与预期
- 输入：调用 `previewClaimSubmission`，参数 `id: "clm_sg2027_004"`。
- 预期：列出待提交的已核验修订版（如 `loss_list v2`）及仍缺材料清单，并声明系统仅登记回执、不自动向保险公司外发材料。

## 失败与恢复
- 尚未经独立核验（仍为 `draft`）的材料不可直接冻结提交，须先由非上传人完成独立核验。
- 系统重启时会自动执行防重逾期扫描，确保不遗漏且不重复生成逾期提醒。

## 禁止行为与脱敏反例
- 禁止将系统倒计时当作多法域法定时效的法律保证；禁止删除已提交历史版本。
- 脱敏反例：伤情医疗摘要附件必须标记 `injury_sensitive`，未授权人员在 `previewClaimSubmission` 中既看不到附件也看不到隐藏数量。
