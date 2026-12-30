---
id: expenses-faq.faq
title: 费用报销与预算台账常见问题
type: faq
feature: expenses
scope: end-user
locale: zh
aliases:
  - 发票号重复被拦截怎么办
  - 报销超标能不能提交
  - 为什么看不到其他人的报销单
related_tools: []
related_pages: [application]
last_verified: "0.1.0"
---

# 常见问题

## 为什么提示发票号码重复（INVOICE_DUPLICATE）？
为杜绝一票多报，系统对所有有效报销单明细中的发票号码启用了全局唯一查重锁。提示中会明确显示该发票号已被哪张报销单占用，请核对发票号或联系对应单据发起人处理。

## 费用超过标准红线会被硬性禁止提交吗？
不会。费用标准采用柔性软拦截机制：超标明细会高亮显示「超标 ¥XX」徽标，只需填写合理的超标说明即可正常提交，审批人会在列表与详情中重点看到超标明细。

## 谁可以查看全公司报销单与执行打款？
在应用配置中设置为「财务/管理员（`EXPENSES_ADMIN_USER_IDS`）」或 系统管理员的成员可管理预算池、费用标准与全部单据；设置为「财务打款员（`EXPENSES_FINANCE_USER_IDS`）」的成员可执行批次打款、借款放款与台账导出；普通员工仅可见自己发起或参与审批的单据。
