---
id: samples-concept-request-version-unit
locale: zh
feature: request-version-unit
related_tools:
  - listSampleRequests
  - getSampleRequest
  - listSampleUnits
last_verified: "2027-03-25"
---

# 打样需求、不可变技术版与唯一实物码的核心区别

## 角色前提
- 适用角色：业务员、研发打样工程师、样品间保管人、独立审批人。
- AI 代理仅可调用脱敏只读工具（`listSampleRequests`、`getSampleRequest`、`listSampleUnits`），无权直接冻结版次、确认客户结论或变更实物保管状态。

## 核心概念
1. **打样需求（Sample Request）**：围绕特定客户与商品的打样工单主线（如 `SP-2027-021 折叠收纳盒`），贯穿多轮改样与确认。
2. **不可变技术修订版（Spec Version）**：状态流转 `draft -> frozen -> superseded`。一旦冻结即生成 SHA-256 摘要且不可原位改参；任何尺寸/材质/颜色改动都必须新建下一修订版（如 A 版 -> B 版 -> C 版），避免“最后发的那版文件”歧义。
3. **唯一实物码（Physical Unit）**：每次收样验收通过后按件生成唯一编码（如 `SP021-B-01/02/03`），不把同款 3 件合并为“数量 3”任意出借。每件实物同一时刻仅属于 10 个互斥保管状态之一。
4. **与通用设备借还的区别**：本应用借还必须串联技术版次、客户确认与金样封存；不替代固定资产、商品库存、报价单或批量生产工单。

## 查询步骤与示例
1. 调用 `listSampleRequests` 按客户或状态筛选需求。
2. 调用 `getSampleRequest` 传入 `id: "req_sp2027_021"` 查看 Rev A/B 差异、制样验收、实物去向与客户反馈。
3. 调用 `listSampleUnits` 传入 `unit_code: "SP021-B-01"` 核对精确实物状态。

## 预期结果与失败恢复
- 返回对应需求的版本列表、SHA-256 摘要与实物保管状态；未查到时返回中性 404，请核对编号是否属于当前工作区。

## 禁止行为与脱敏反例
- **禁止**在已冻结版次原位覆写参数，或把历史 A 版确认套用到 B 版实物。
- **脱敏反例**：演示数据仅使用“北岸商贸演示公司”及脱敏电话 `138****4201`，禁止录入真实客户隐私或内部报价底价供外部展示。
