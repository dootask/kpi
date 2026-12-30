---
id: transfer-and-conservation-zh
locale: zh
feature: transfers
related_tools:
  - getCashMetrics
  - listCashTransfers
last_verified: 2027-02-01
---

# 钱箱与保险箱在途移交及守恒公式

## 角色前提
- 发出人（收银员/保管人）创建并发送移交单；接收人（门店保险箱保管人/总部财务）核点签收，发出人与接收人必须为不同主体。
- 可调用 `getCashMetrics` 与 `listCashTransfers` 按币种核查在手余额与在途余额。

## 核心守恒公式
每一笔已发出的移交单严格满足：
`发出金额 (sent) = 已接收 (received) + 已退回 (returned) + 已批准损失 (loss) + 在途余额 (outstanding)`，且 `outstanding >= 0`。

## 操作步骤
1. **同币种建单与发出**：选择同一币种的源位置与目的位置（如 `SZ01-A` → `SZ01-SAFE`），输入移交金额与封袋号。发出瞬间源余额扣减，金额进入在途，目的余额**不会**提前增加。
2. **全额或部分接收**：接收人按实收金额签收（如发出 500.00 元，实收 480.00 元），目的余额增加 480.00 元，余 20.00 元继续停留在途，不会自动按全额入账。
3. **余款退回或定损复核**：剩余 20.00 元可办理退回源位置（退回后源余额加回 20.00 元，双方及在途总额守恒），或由独立复核人审批在途损失。

## 失败恢复与禁止行为
- 并发双收同一在途余额时，系统通过乐观锁 `expected_version` 保证仅一次成功，重复请求返回 409 `VERSION_CONFLICT`。
- 严禁跨币种（如 CNY 与 USD）创建移交单或净额抵销（422 `CROSS_CURRENCY_NETTING_FORBIDDEN`）。
- 严禁未签收前在两处同时计入同一笔现金。
