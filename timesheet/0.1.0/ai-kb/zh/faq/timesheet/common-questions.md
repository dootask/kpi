---
id: timesheet-faq.faq
title: 工时与资源负荷常见问题
type: faq
feature: timesheet
scope: end-user
locale: zh
aliases:
  - 周报提交后还能修改吗
  - 怎么配置管理员和默认周容量
  - 计时器刷新页面会丢吗
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 timesheet 插件
last_verified: "0.1.0"
---

# 工时与资源负荷常见问题

## 计时器刷新页面或切走后会丢失吗？
不会。点击「开始计时」后，计时开始时间与任务信息会立即写入服务端数据库；重新打开应用时会自动恢复并继续实时计时。

## 周报提交后还能修改吗？
- **待审批状态**：填报人可自行点击「撤回提交」退回草稿状态再修改。
- **已通过状态**：周报已锁定，需联系管理员在「周报审批」中点击「解锁退回」后方可重新编辑。
- **已驳回状态**：可直接查看驳回原因，修改后重新提交审批。

## 如何配置插件管理员与默认周工时容量？
在 DooTask 应用市场找到「工时与负荷」插件的安装配置：
- `TIMESHEET_ADMIN_USER_IDS`：指定插件管理员，留空则默认由 DooTask 系统管理员担任。
- `TIMESHEET_WEEKLY_CAPACITY`：设置每位成员每周的标准工时容量（默认 40 小时），用于计算资源负荷率。
修改参数后重启应用即可生效。
