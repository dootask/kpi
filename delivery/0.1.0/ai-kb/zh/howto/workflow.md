---
id: delivery-howto-workflow-zh
locale: zh
feature: delivery-dispatch-pod
related_tools:
  - draftRoute
  - listMyStops
  - getPodStatus
  - listUnclearedReturns
last_verified: "2026-12-29"
---

# 配送签收操作指南：从派单导入到核清关单

## 1. 批量导入 CSV 与建线调度
1. 在「调度」Tab 点击「新建线路」或调用 `draftRoute` 创建草稿线路。
2. 点击「导入 CSV」，可下载 UTF-8 BOM 示例模板，包含列：`customer_name,contact_name,contact_phone,address,zone,time_window,order_no,sku,item_name,unit,unit_price,dispatched_qty`。
3. 先点「校验预览」确认有效行与错误行位置，确认无误后点击「确认导入」。
4. 使用站序上下箭头手工排站序，打印 A4 装车配货清单交付司机。

## 2. 司机大触控单站作业与弱网暂存
1. 司机在「今日线路」点击停靠点的「进入单站作业」。
2. 扫描单号/SKU 完成装车核货，抵达后点击「打卡到达本站」。
3. 使用加减步进器核对逐件实收、拒收、少货与待重投数量，实时确保守恒条显示「守恒 ✓」。
4. 若为同事/前台/门卫或司机代签，必须选择对应代收关系并注明授权原因；拍照并由签收人手写签名。
5. 提交前系统弹出二次确认汇总实收与拒收数；若遇弱网失败，表单会携带唯一 `device_event_id` 自动进入本地队列，底栏显示「待同步 N」，恢复网络后点击「立即同步」即可幂等提交。

## 3. 异常返仓、少损裁决与关单
1. 在「异常返仓」Tab 查看全部阻断关单的未核清商品行（对应 `listUnclearedReturns`）。
2. 对拒收货品点击「返仓销账」，核验品相并录入返仓条码完成销账；完成后可一键「导出退回 CSV」供退换货系统导入。
3. 对少货/破损货品点击「少损裁决」，选择仓配少装/承运理赔/内部豁免并写明核查依据。
4. 全部站点与异常核清后，回到「今日线路」或「调度」点击「核清关单」。
