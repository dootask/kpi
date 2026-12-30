---
id: recruiting-security.faq
title: 简历隐私安全、投递通知与嵌入常见问题
type: faq
feature: recruiting
scope: end-user
locale: zh
aliases:
  - 外部投递支持哪些简历格式
  - 求职者简历链接会被外泄吗
  - 官网 iframe 嵌入如何自适应高度
related_tools: []
related_pages: [application]
prerequisites:
  - 已安装 recruiting 插件
last_verified: "0.1.1"
---

# 简历隐私安全、投递通知与嵌入常见问题

## 外部投递支持哪些简历格式？
仅允许上传 `.pdf`、`.doc`、`.docx` 格式，单文件不超过 10MB；系统严格拦截 `.html`、`.js`、`.svg`、`.php`、`.exe`、`.sh` 等可执行或脚本文件，防止 XSS 风险。

## 求职者简历链接会无鉴权暴露吗？
不会。所有简历均存储在受保护目录中，不存在无鉴权静态下载地址；内部 HR 与面试官每次预览或下载时，后端会校验登录态并签发 60 秒一次性短链。

## 官网 `<iframe>` 嵌入如何避免双滚动条？
使用 `?embed=1` 嵌入后，页面会通过 `ResizeObserver` 向父页面发送 `{ type: 'dootask:recruiting:resize', height }` 消息，投递成功会发送 `{ type: 'dootask:recruiting:applied', jobSlug, applicationCode }`，父页监听消息动态更新 iframe 高度即可。
