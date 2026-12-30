---
id: errors.overview.concept
title: 异常追踪核心机制：指纹归并、采样分离与部署序回归
type: concept
feature: errors
scope: end-user
locale: zh
aliases:
  - 异常追踪怎么归并问题
  - 为什么事件数大于已采样数
  - 什么是部署序号回归判定
  - 异常追踪支持哪些协议
related_tools: [getDashboard, listIssues, getIssueTrend]
related_pages: [application]
prerequisites:
  - 已登录工作台并具有对应项目的访问权限
negative:
  - 不冒充全量 Sentry 协议兼容，仅承诺自有轻量 JSON 契约字段
  - 不做通用日志采集、APM 链路追踪或用户会话录像
  - 不联网拉取外部 SourceMap，仅支持手动上传离线解析
last_verified: v0.1.0
---

# 异常追踪核心机制

「异常追踪」用于在工作台内集中归并应用异常、追踪版本回归并保障入站隐私安全。

## 1. 堆栈指纹归并依据
系统按 **异常类型 + 业务错误码 + 规范化后的前 3 个应用栈帧（`in_app`）** 计算稳定 SHA-256 指纹：
- 自动剔除 UUID、十六进制内存地址与随机数字订单号等噪声；
- 自动保留业务错误码（如 `ERR_ORDER_409`、`ERR_PAY_502`），避免不同业务失败混为一谈；
- 框架行（如 `node_modules/`、`runtime/`、`net/http/`）不主导归并。人工合并问题时，原指纹会保存在 `fingerprint_map` 中，后续同栈事件继续自动归入主问题。

## 2. 异常风暴计数与样本分离
为应对突发异常风暴，系统将 **小时聚合计数** 与 **详细事件样本** 解耦存储：
- 每条有效事件都会精确累加到问题总次数与小时趋势表（例如 1000 条不同 `event_id` 的同栈异常会精确记录 `1000`）；
- 样本表按每问题每小时采样上限受限留存，因此列表中的「事件数 / 已采样数」会出现前者远大于后者的正常现象。

## 3. 按部署序列（`deploy_seq`）判定回归
每个版本按部署顺序分配单调递增的整数 `deploy_seq`，系统绝不按版本字符串字典序比较新旧，从而避免旧版迟到事件误触发回归。
