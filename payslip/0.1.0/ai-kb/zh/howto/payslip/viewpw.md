---
id: payslip.viewpw.howto.zh
title: 查看密码
type: howto
feature: payslip
scope: admin
locale: zh
aliases:
  - 工资条查看密码怎么设
  - 给员工端加口令
  - 关闭查看密码
  - 共享设备保护
related_tools: []
prerequisites:
  - 需要管理员身份
negative:
  - 系统只存哈希，不保存明文密码
last_verified: v1.7.90
---

# 查看密码

## 用途
「查看密码」为员工端开启二次口令：开启后员工进入需先输入你设置的密码才能看到工资条，适用于共享设备等场景。

## 操作步骤
1. 在管理界面「查看密码」设置一个密码并保存。
2. 员工端打开时需先输入该密码才能查看本人工资条。
3. 留空并保存即关闭此保护。

## 字段说明
- 密码以哈希存储，系统不保存明文。

## 不支持
- 管理员不受查看密码限制。
- 忘记密码无法找回明文，只能重设新密码。
