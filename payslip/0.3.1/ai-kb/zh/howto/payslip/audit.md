---
id: payslip.audit.howto.zh
title: 操作记录（审计日志）
type: howto
feature: payslip
scope: admin
locale: zh
aliases:
  - 工资条操作记录在哪看
  - 谁改了工资条
  - 审计日志
  - 工资条操作留痕
related_tools: []
prerequisites:
  - 需要管理员身份
negative:
  - 操作记录仅管理员可见
last_verified: v1.7.90
---

# 操作记录（审计日志）

## 入口
管理界面「操作记录」，按时间倒序展示。

## 记录内容
- 留痕所有管理写操作：发放 / 撤回 / 删除、批量提交、模板与设置变更、异议处理、备份与还原等，并记录操作人。
- 撤回、删除、超阈值放行等高危动作会标红，便于事后追溯。

## 权限要求
- 仅管理员可见。

## 不支持
- 操作记录只读，不能手动编辑或删除条目。
- 员工看不到操作记录，也无法导出审计日志。
