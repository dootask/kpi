---
id: esign-workflow.howto
title: 制模、串并签发起、CSV 批发与离线验真操作指南
type: howto
feature: esign
scope: end-user
locale: zh
aliases:
  - 如何创建电子签约模板
  - 怎么设置先并签再串签
  - 如何用 CSV 批量发起合同
  - 如何离线验证签好的 PDF
related_tools: [validateTemplate, draftEnvelope, getSigningProgress, verifyPublicDocument]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# 电子签约操作指南

## 1. 上传 PDF 与可视化制模
1. 在「模板库」点击「上传模板」，选择未加密且不含活动脚本（`/JavaScript`、`/OpenAction`）的 PDF 文件。
2. 在全宽制模工作面中配置签署角色（支持颜色区分与步骤号），向页面拖入签名、印章、姓名、日期、文本或复选框域，支持对齐吸附、方向键微调与跨页复制。
3. 点击「发前校验」确认所有签署角色均有字段、无越界与严重重叠。

## 2. 发起串签、并签与抄送
- **并签**：为多名签署人设置相同的步骤号（如均为步骤 1），他们可同时签署。
- **串签**：为下一轮签署人设置更大的步骤号（如步骤 2），须待步骤 1 全部签署完毕后才会激活。
- **认证级别**：内部成员默认「工作台身份」；外部签署人可选「外部链接+口令」或「外部链接+验证码」。

## 3. CSV 批量发起与失败重试
- 点击顶栏「CSV 批发」，选择模板并下载示例 CSV（UTF-8 BOM）。
- 逐列填写 `title`、`<roleKey>_name`、`<roleKey>_email`、`<roleKey>_passcode` 及 `var_<key>`。
- 先执行「逐行校验预览」，核对无误后二次确认发起；若有单行失败，可仅针对失败行修正后点击「仅重试失败行」，绝不重复发送已成功的信封。

## 4. 离线与公开验真
- 打开「归档验真」或独立验真页，拖入成品 PDF（可选填验证编号），即可在不暴露原件的前提下核对 SHA-256 摘要与组织 Ed25519 签名。
- 也可下载证据包 ZIP，使用其中的 `public-key.pem`、`manifest.json` 和 `manifest.sig.b64`，按 `VERIFY_README.txt` 通过 `sha256sum` 与 `openssl pkeyutl -verify` 离线独立验签。
