---
id: fieldservice-quickstart.howto
title: 外勤服务快速开始与派工改派流程
type: howto
feature: fieldservice
scope: end-user
locale: zh
aliases:
  - 外勤服务怎么用
  - 如何派发外勤工单
  - 怎么改派技师
related_tools: [listServiceOrders, createServiceOrder, assignServiceOrder]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# 快速开始与派工流程

1. **从模板建单**：进入「工单调度」，点击「新建工单」，选择安装、巡检、维修或回访模板，填写客户、站点、设备编码、SLA 时限（小时）、项目时区、技能要求、安全前置条件和初始授权材料清单。
2. **分派主执行人**：同一任务同一时刻仅允许一名活跃主执行人（`primary`）。通过组织架构选人分派技师并排定计划时间窗。
3. **改派留痕**：任务已指派后如需更换技师，必须填写改派原因；系统自动结束旧指派记录，并向原技师与新技师发送改派通知。
4. **结构化筛选与导入导出**：支持按客户、站点、技能、状态、服务类型与时间范围组合筛选，支持 UTF-8 BOM CSV 预检导入与含时区 CSV 导出。
