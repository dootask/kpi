---
id: bookings-overview.concept
title: 预约排期中心是什么
type: concept
feature: bookings
scope: end-user
locale: zh
aliases:
  - 预约排期中心有什么功能
  - bookings 是干什么的
  - 怎么让外部客户在线预约演示或面试时间
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 bookings 插件
negative:
  - 暂不支持双向同步外部 Google/Outlook 日历，但支持下载标准 .ics 文件导入各端日历
last_verified: "0.1.1"
---

# 预约排期中心是什么

## 定义
预约排期中心（`bookings`）是工作区的企业级对外预约与排期插件（对标 Cal.com / Calendly），用于销售产品演示、HR 面试预约、技术支持远程排查与客户 1v1 咨询。

## 核心能力
- **预约类型与团队轮询（Round-Robin）**：可配置多个对外预约入口（自定义 slug、15/30/45/60/90 分钟时长、前后缓冲、单日上限、最少提前小时数、会议方式与自定义补充问题），支持个人预约与按近期接单量自动分配空闲成员的团队轮询。
- **个人可用时段与例外日期**：自由设置每周工作日可预约时间段与休假/封锁日，内置防冲突计算引擎自动剔除已确认预约与缓冲区间。
- **免登录公开预约与 iframe 嵌入**：外部访客免登录打开 `/apps/bookings/b/<slug>` 实时选时间提交预约，后端事务防超卖，成功后生成预约编号、私密自助管理链接（改期/取消）与 `.ics` 日历文件，并提供二维码与官网 `<iframe>` 嵌入代码生成器。
- **内部日程看板与任务联动**：KPI 卡片联动筛选、机器人卡片通知与会前 15 分钟定时提醒、详情抽屉一键调用 `addTask` 创建跟进任务，以及双工作表真 Excel（`.xlsx`）导出。
