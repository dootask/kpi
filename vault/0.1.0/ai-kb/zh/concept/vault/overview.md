---
id: vault-overview.concept
title: 团队账号与密钥保险箱是什么
type: concept
feature: vault
scope: end-user
locale: zh
aliases:
  - 密钥保险箱插件有什么功能
  - vault 是干什么的
  - 团队怎么安全共享密码和 2FA 动态码
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 vault 插件
negative:
  - 列表接口和机器人通知卡片绝不会输出明文密码或密钥
last_verified: "0.1.0"
---

# 团队账号与密钥保险箱是什么

## 定义
团队账号与密钥保险箱（`vault`）是 DooTask 的企业级安全凭据管理插件，用于统一加密保管团队共享账号密码、API Key、服务器连接、SSL 证书、安全备注以及 2FA（TOTP）动态验证码。

## 核心能力
- **多保险库与分权隔离**：按团队或业务线建立独立保险库，按 DooTask 成员与部门授予只读（`viewer`）、编辑（`editor`）或管理（`admin`）权限。
- **服务端 AES-256-GCM 强加密**：所有敏感字段在服务端加密落盘，列表只展示元信息，显式查看/复制/取码时才解密并同步写入不可篡改审计日志。
- **共享 TOTP 2FA 动态验证码**：录入 Base32 Secret 或 `otpauth://totp/...` URI 后，被授权成员可实时查看 6 位动态码与 30 秒倒计时并一键复制。
- **到期轮换预警**：定时扫描即将到期或已过期凭据，通过机器人推送不含明文的预警卡片，并支持一键创建 DooTask 轮换任务。
