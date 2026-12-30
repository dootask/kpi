---
id: vault-security-and-permissions.faq
title: 密钥保险箱的加密与权限安全说明
type: faq
feature: vault
scope: end-user
locale: zh
aliases:
  - 密码存在数据库里安全吗
  - 为什么我看不到某个保险库
  - 查看密码会被记录吗
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 vault 插件
last_verified: "0.2.0"
---

# 密钥保险箱的加密与权限安全说明

- **数据加密方式**：所有密码、API Key、TOTP 密钥、私钥与安全备注在服务端通过 AES-256-GCM（每条独立 12 字节随机 IV + AuthTag）加密后才写入数据库，数据库文件中不存明文。
- **权限隔离**：每个保险库可按 DooTask 成员或部门独立授予 `viewer`（只读查看/复制/取码）、`editor`（增改凭据）或 `admin`（管理成员与删除）。未授权成员无法看到该保险库及其中任何凭据。
- **审计留痕**：每次显式显示密码、复制密钥、获取动态验证码、增改删凭据以及权限变更都会同步写入不可篡改的审计日志，供管理员事后追溯。
