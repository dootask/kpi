---
id: vault-totp-and-rotation.howto
title: 如何配置共享 2FA 动态验证码与到期轮换提醒
type: howto
feature: vault
scope: end-user
locale: zh
aliases:
  - 怎么添加 TOTP 2FA 验证码
  - 怎么设置密钥或证书到期提醒
  - 共享公众号怎么不用每次找老板要验证码
related_tools: []
related_pages: [application]
prerequisites:
  - 在对应保险库拥有 editor 或 admin 权限
last_verified: "0.1.0"
---

# 如何配置共享 2FA 动态验证码与到期轮换提醒

## 配置共享 2FA 动态验证码
1. 打开 **密钥保险箱 → 凭据库**，新建或编辑凭据。
2. 在「TOTP 2FA 密钥」输入框中，粘贴服务商提供的 Base32 密钥，或直接粘贴完整的 `otpauth://totp/...` 链接。
3. 保存后，该保险库内拥有只读及以上权限的成员打开凭据详情，点击「获取动态验证码」即可实时查看 6 位动态码与 30 秒倒计时并一键复制（每次取码自动记入审计日志）。

## 配置到期轮换提醒
1. 编辑凭据时设置「到期 / 建议轮换日期」与「提前提醒天数」（默认 14 天）。
2. 系统会定时扫描即将到期和已过期的凭据，通过机器人向对应保险库管理员推送预警卡片（不含明文密钥），并同步更新应用菜单角标数字。
3. 点击预警卡片可直达该凭据详情，并可一键点击「创建轮换任务」生成 DooTask 待办任务。
