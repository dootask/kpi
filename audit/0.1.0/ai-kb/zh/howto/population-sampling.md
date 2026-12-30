---
id: audit-howto-population-sampling-zh
locale: zh
feature: population-sampling
related_tools:
  - previewImport
  - previewAuditSample
last_verified: 2026-12-29
---

# 总体导入与确定性抽样操作指南

## 角色前提
- 项目主审或审计员执行总体 CSV 导入预检（`previewImport`）与确定性抽样试算（`previewAuditSample`）。
- 正式提交总体与冻结样本集必须由授权人员在界面复核后操作。

## 标准步骤
1. 准备 UTF-8 CSV 文件（列：`source_key,amount,currency,stratum,vendor,summary`）。
2. 调用 `previewImport` 执行逐行校验，确认无重复来源键与金额格式错误后，在界面点击「提交生成总体快照」。
3. 总体按币种独立汇总（严禁混加不同币种金额）；若后续补录记录，系统生成总体 `v2` 快照，绝不改动基于 `v1` 已冻结的样本集。
4. 调用 `previewAuditSample`，指定方法（`stratified` / `random` / `judgmental`）、固定随机种子（如 `seed=202701`）与抽样数量（如 `10`）。

## 输入示例与预期
- **输入**：`populationId = "pop-ns1-v1"`, `method = "stratified"`, `seed = 202701`, `sampleSize = 10`。
- **预期**：采用 `SPLITMIX64-v1` 算法连续两次预览返回完全一致的 10 个唯一 `sourceKey`（含 `CG-0088`）。

## 失败恢复
- 若预检返回 `DUPLICATE_SOURCE_KEY`，请去重或修正来源键后重新预检；失败批次不会写入半张正式总体。

## 禁止行为与脱敏反例
- **禁止**：不可将 10 笔抽样无例外直接表述为「100 笔总体绝对无误」；人工挑样未填写理由将被拒绝；AI 不得直接冻结正式样本集。
- **反例**：CSV 含恶意公式 `=CMD|...` 时，导出层会自动转义防注入且不执行其中内容。
