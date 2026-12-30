---
id: samples-howto-shipment-confirmation
locale: zh
feature: shipment-confirmation
related_tools:
  - previewSampleShipment
  - createSampleShipment
  - dispatchSampleShipment
  - recordSampleTracking
  - confirmSamplePhysicalReceipt
  - recordSampleCustomerFeedback
  - createSampleConfirmationGrant
  - revokeSampleConfirmationGrant
last_verified: "2027-03-25"
---

# 寄样发运、物流实收分离与一次性客户确认外链

## 角色前提
- 寄样预检（`previewSampleShipment`）支持 D 级试算；建单、发运、登记物流、确认实收、代录反馈与签发/撤销外链均为 H 级人工授权操作。
- 完整客户收件地址仅对具名授权角色可见，无权角色与 AI 调用始终返回脱敏地址。

## 操作步骤
1. **预检与原子预留**：先调 `previewSampleShipment` 核查选中实物是否全为 `available`、无 `unit_claims` 独占冲突且属同一冻结版次；确认后调 `createSampleShipment` 单事务锁定实物。
2. **发运与物流节点**：调 `dispatchSampleShipment` 录入承运商与运单号；后续通过 `recordSampleTracking` 登记节点。**承运妥投（`delivered`）只更新物流状态，绝不自动标记客户实收或技术接受**。
3. **客户实收与技术确认**：客户拆包核实后调 `confirmSamplePhysicalReceipt`（实物转为 `at_customer`）。技术确认通过以下二选一完成：
   - **人工代录**：调 `recordSampleCustomerFeedback`，**必须填写 `evidence_ref`（邮件号/截图附件号）**；
   - **显式外链（默认关闭）**：调 `createSampleConfirmationGrant` 生成一次性高熵链接（服务端仅存 SHA-256 摘要，令牌仅返回一次），支持即时调用 `revokeSampleConfirmationGrant` 撤销。

## 输入示例
```json
{
  "result": "accepted",
  "confirmed_by": "林采薇（北岸商贸演示公司）",
  "evidence_ref": "MAIL-20270311-NORTHSHORE-OK",
  "comments": "松绿色与2.5mm加厚灰板达标"
}
```

## 预期结果与失败恢复
- 外部客户提交时校验 `spec_digest`：同载荷重放幂等返回原记录，异载荷返回 409，已撤销链接立即可拦截已打开页面。
- 若客户给出 `accepted_with_conditions` 或 `rejected`，请新建修订版次再重新走确认流程，原反馈永久留存。

## 禁止行为与脱敏反例
- **严禁 AI 代替客户确认或伪造证据编号**。
- **反例**：外部确认页严禁展示内部打样成本（`internal_cost_minor`）、快递费用、其他客户数据或样品间库存。
