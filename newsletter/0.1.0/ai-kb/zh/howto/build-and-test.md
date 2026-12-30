---
id: newsletter-howto-build-and-test
locale: zh
feature: campaign-authoring
related_tools:
  - createNewsletterDraft
  - previewNewsletter
last_verified: "2026-12-29"
---

# 创建双格式活动、变量回退预览与 EML 模拟验收

## 角色前提
市场编辑（及协助起草的 AI 助手）可创建活动草稿并执行渲染预览；提交复核、发测试件与排期发信须由授权人在界面完成。

## 操作步骤
1. 调用 `createNewsletterDraft` 创建草稿，同时提供安全 HTML 与纯文本正文，并在主题或正文中使用白名单变量回退，例如 `您好，{{name|朋友}}`。
2. 调用 `previewNewsletter` 验证：
   - 当 `sample_name` 为空时，自动回退为 `朋友`；
   - HTML 中的 `<script>`、`<form>`、`on*` 事件属性已被自动剥离；
   - 退订链接 `{{unsubscribe_url}}` 与发件身份状态检查结果。
3. 未配置外部 SMTP 时，可直接在界面导出标准 `.eml` 文件或在本地模拟收件箱验收（导出 EML 绝不计入真实中继提交数）。

## 输入示例
```json
{
  "code": "NL-2027-002",
  "title": "夏季视觉观察",
  "subject": "您好，{{name|朋友}}｜青杉设计周刊",
  "html": "<h2>您好，{{name|朋友}}</h2><p>欢迎阅读本期内容。<a href=\"{{unsubscribe_url}}\">一键退订</a></p>",
  "text": "您好，{{name|朋友}}\n退订：{{unsubscribe_url}}"
}
```

## 预期结果
- 草稿创建成功（默认关闭打开率像素与链接追踪）。
- 预览返回渲染后的 HTML、纯文本、剔除警告清单及预计合格收件人数量。

## 失败恢复
- 若活动已离开草稿状态（如待复核或已批准），直接覆盖会返回 409，请设置 `create_new_version: true` 生成新版本草稿并重新送审。

## 禁止行为与脱敏反例
- **禁止**在正文插入脚本、表单或未经披露的隐蔽追踪像素。
- **反例**：`{"subject": "给 13800138000 的优惠"}` —— 严禁在公共模板草稿中硬编码真实个人敏感信息。
