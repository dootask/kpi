---
id: esign-overview.concept
title: 电子签约核心概念、角色与防篡改机制
type: concept
feature: esign
scope: end-user
locale: zh
aliases:
  - 电子签约怎么防篡改
  - 图片印章和数字签名有什么区别
  - 商业 CA 证书信任未知是什么意思
related_tools: [getMe, getDashboard, listPublicKeys]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# 电子签约核心概念与信任边界

## 图片签章与组织数字签名的区别
- **可见签章/手写图**：仅将签名、印章或日期文字按 PDF CropBox 与旋转角度（0°/90°/180°/270°）叠印到页面视觉位置，方便人眼阅读，但单靠图片本身不能证明文件未被修改。
- **SHA-256 摘要 + 组织 Ed25519 分离签名**：信封完结时，系统对成品 PDF 计算 SHA-256 摘要并结合哈希审计链生成规范清单 `manifest.json`，使用组织受控 Ed25519 私钥签名并生成独立审计证书 PDF。修改成品 PDF 的任意 1 个字节都会导致 SHA-256 摘要不匹配、验真立即失败。
- **三层诚实信任标注**：系统在成品详情页与独立验真页明确区分：
  1. `SHA-256 摘要一致`：上传文件字节与完结存证摘要完全吻合；
  2. `组织 Ed25519 签名有效`：使用公布的组织公钥验证清单签名通过；
  3. `商业 CA 证书信任未知`：本插件默认自包含运行、不绑定外部商业 CA 证书链，因此不会假冒 Adobe/商业 CA 受信签章。

## 角色与状态流转
- **角色**：管理员（密钥/角色治理）、模板管理员、印章保管人（按文件摘要授权用印）、发起人、签署人、抄送人（仅看完结版）、审计员。
- **状态机**：`草稿 (draft)` → `待签署 (sent)` → `签署中 (in_progress)` → `合成中 (synthesizing)` → `已完成 (completed)`；任一活跃签署人拒签将立即终结为 `已拒签 (declined)`，后续轮次签署人永不放行；发起人撤回后立即变为 `已撤回 (voided)` 且所有外签链接即时失效。
