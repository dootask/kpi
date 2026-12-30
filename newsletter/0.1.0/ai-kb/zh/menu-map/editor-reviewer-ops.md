---
id: newsletter-menu-map-roles
locale: zh
feature: role-navigation
related_tools:
  - listSubscribers
  - getNewsletterCampaign
  - getNewsletterMetrics
last_verified: "2026-12-29"
---

# 菜单导航与角色权限分工地图

## 角色前提
本工作台严格执行职责分离，系统管理员默认配置权限不自动等同于任意批量导发权，凭据与外发动作实行最小授权。

## 主导航模块与角色映射
1. **订阅者**（市场编辑 / 订阅管理员）：查看脱敏订户、同意代次与来源证明、CSV 隔离导入、版本化分群预览及公开订阅链接/嵌入代码。
2. **活动编辑**（市场编辑 / 独立复核人）：双格式 HTML+纯文本编辑、变量回退预览、导出 EML、送审与独立复核（作者禁止自批）。
3. **发送队列**（运维 / 复核人）：冻结快照定时、执行本地队列、暂停/恢复/取消未发项、审慎人工确认重试 `uncertain`。
4. **退订抑制**（订阅管理员 / 运维）：工作区最高优先抑制列表、手工新增抑制、按 `Message-ID` 导入 DSN 硬退信回执。
5. **通道与报告**（运维 / 全员只读报告）：发件身份 SPF/DKIM/DMARC 提示、SMTP 通道配置（凭据只写不回读）、本地模拟收件箱验收、诚实指标分列与审计日志。

## 操作步骤与示例
- AI 辅助盘点示例：先调用 `listSubscribers` 核对同意状态分布，再调用 `getNewsletterCampaign` 与 `getNewsletterMetrics` 汇总分列指标。

## 失败恢复
- 遇到 403 `self_review_forbidden` 时，需由非作者的独立复核人审批；遇到 403 `ai_forbidden` 时，需由授权人在界面手工确认执行。

## 禁止行为与脱敏反例
- **禁止**向 AI 或无权成员暴露 SMTP 密码、回调签名密钥或未脱敏批量邮箱。
- **反例**：`{"password": "plain-smtp-password"}` —— 任何通道配置回包或排障记录中绝不出现明文凭据。
