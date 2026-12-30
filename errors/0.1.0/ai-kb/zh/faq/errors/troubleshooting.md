---
id: errors.troubleshooting.faq
title: 常见问题：迟到事件不回归、隐私脱敏与样本清理
type: faq
feature: errors
scope: end-user
locale: zh
aliases:
  - 为什么旧版本报错没有触发回归
  - 清理样本后趋势图会消失吗
  - 误上报了 Authorization 或 Cookie 会存进数据库吗
  - 上报返回 413 或 429 怎么办
related_tools: [getIssueTrend, getRedactedSample, compareReleases]
related_pages: [application]
prerequisites:
  - 已登录工作台
negative:
  - 服务端不保存明文上报密钥，遗忘密钥只能轮换而无法找回
  - 被入库前脱敏丢弃的请求体和认证头无法恢复查看
last_verified: v0.1.0
---

# 异常追踪常见问题排查

## 1. 为什么旧版本又报了错，但问题仍显示「已解决」？
系统严格按版本部署序号 `deploy_seq` 判断回归。假设问题标记在 `v2.0.0`（`deploy_seq=3`）修复，后续收到未升级客户端发来的 `v1.9.0`（`deploy_seq=2`）甚至字典序更大的旧版 `v9.0.0-legacy`（`deploy_seq=1`）迟到事件时，因为 `deploy_seq < 3`，系统只会将其计入总次数与版本历史分布，**不会误触发回归重开**。只有同版或更新版本（`deploy_seq >= 3`）再现才会转为「已回归」；无版本号事件则标为待人工核查。

## 2. 误上报了 Authorization、Cookie 或查询串 Token 怎么办？
入站管道在**入库前**即执行强脱敏：彻底丢弃请求体、查询串、Cookie、`Authorization`/`X-API-Key` 等敏感头，并用正则抹除消息与堆栈中的 Bearer Token、JWT 和密码键值。数据库、脱敏原始视图与 CSV 导出中均不留存任何敏感原文。

## 3. 清理过期样本或一键清样本后，趋势图会丢吗？
不会。样本默认留存 14 天，小时趋势默认留存 90 天。在「接入设置」执行「一键清理全部样本」后，仅清空 `event_samples` 明细，小时级趋势图与问题总事件数完整保留。

## 4. 上报收到 413 / 429 / 去重提示代表什么？
- **413**：单事件超过 64 KB 上限，请精简帧数并移除大文本。
- **429**：触发项目日配额背压，请在客户端退避重试或由维护者调高配额。
- **去重（200 deduped）**：同项目下重复 `event_id` 仅计 1 次。
