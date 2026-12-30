---
id: commission-howto-workflow-zh
locale: zh
feature: commission-workflow
related_tools:
  - getMyEarnings
  - explainEarning
  - simulatePlan
  - listSettlementIssues
last_verified: "2026-12-29"
---

# 销售提成操作指南：导入、试算、跨期退款与结算导出

## 1. CSV 批量导入订单与回款/退款
1. 进入「业绩明细」页签，点击「CSV 导入」。
2. 选择导入类型（订单业绩行 或 分期回款/退款），可点击「下载模板」获取 UTF-8 BOM 示例文件：
   - 订单样例：`source_no,order_no,customer_name,product_category,department,deal_date,gross_amount,cost_amount,tax_rate_pct,owner_id,owner_name,receipt_amount`
   - 退款样例：`source_no,order_no,entry_type,amount,fee,occurred_date,remark`
3. 先点击「试导预览」核查新增数、来源号重复跳过数与异常行数，再点击「确认导入并重算」。
4. 缺归属人或缺成本的订单会自动进入「异常队列」，运营点击「调整分摊」补齐并冻结后即自动参与重算。

## 2. 方案版本复制与历史差异试算
1. 进入「方案试算」页签，点击现有方案的「复制新版本」生成草稿。
2. 调整阶梯档位、累进/跳档模式、剔税扣成本或毛利门槛，实时查看 SVG 阶梯曲线预览。
3. 在下方「历史数据方案差异试算」选择基准方案 A 与候选方案 B，点击「运行对比试算」查看逐人差额，确认无误后再将新版本状态切换为「生效中」。

## 3. 销售对单、异议裁决与锁单导出工资条
1. 销售在「我的提成」逐笔展开核算公式，确认无误点击「确认对单」；若有异议可对单笔明细点击「发起异议」并上传凭证，**无争议明细仍可先行结算**。
2. 审核人员在「结算与异议」裁决异议（禁止自己复核本人财务调整）；如需跨部门核实，可点击「转项目任务」（正文自动脱敏不含金额）。
3. 主管点击「主管审批」后，独立财务点击「财务锁单」永久冻结该期快照。
4. 锁单后点击「导出工资条 CSV」，勾选映射列生成防公式注入的 UTF-8 BOM 文件，发放完成后登记回执号闭环。
