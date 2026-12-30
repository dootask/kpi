---
id: forms-submit-and-access.faq
title: 公开链接无法提交或提示权限不足怎么办
type: faq
feature: forms
scope: end-user
locale: zh
aliases:
  - 表单链接打不开或不能提交怎么办
  - 提示仅限内部成员填写怎么解决
  - 提示已达份数上限或重复提交怎么办
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 forms 插件
negative:
  - 已超过截止时间或达到份数上限的表单无法绕过限制提交，需管理员调整设置
last_verified: "0.1.0"
---

# 公开链接无法提交或提示权限不足怎么办

## 问题
访客打开 `/apps/forms/f/<shareToken>` 链接时无法提交，或提示「仅限 DooTask 内部成员填写」「访问密码不正确」「限填一次」。

## 原因
- 表单仍处于草稿（draft）、已暂停（paused）或已归档（archived）状态
- 表单访问模式设为 `internal`（仅内部成员），外部浏览器未携带 DooTask 应用令牌
- 表单开启了访问密码保护、总份数上限、截止时间或「限填一次」规则

## 解决
1. 进入该表单的「表单设计」或「收集与分发」页签，确认右上角状态为「收集中」
2. 若希望外部访客免登录填写，将访问模式改为「公开免登录」或「密码访问」并保存
3. 若提示已达上限或超期，清空或调大「总份数上限」与「收集截止时间」后保存即可恢复收集

## 不支持
- 无法在不修改表单规则的情况下绕过截止时间、份数上限或密码校验
