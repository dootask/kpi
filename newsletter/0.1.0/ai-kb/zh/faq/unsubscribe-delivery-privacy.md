---
id: newsletter-faq-unsubscribe-delivery-privacy
locale: zh
feature: unsubscribe-delivery-privacy
related_tools:
  - getNewsletterMetrics
last_verified: "2026-12-29"
---

# 常见问题：一键退订、在途竞态、SMTP 250 与隐私追踪

## 角色前提
适用于所有查看复盘指标与响应订户隐私请求的成员，可配合 `getNewsletterMetrics` 解读活动数据。

## 常见问题解答
1. **为什么 SMTP 返回 250 后状态是 `submitted_to_relay` 而不是 `delivered`？**
   SMTP 250 仅证明上游中继服务器接收了邮件，并不等于到达收件人收件箱。仅当收到验签通过的可信送达回执事件时，才计入 `delivered`。
2. **订户点击退订时恰好有一封邮件正在发送怎么办？**
   退订会立即阻断后续全部排队项；对于已进入网络传输的在途请求，系统会在投递时间线如实记录 `unsubscribed_in_flight` 竞态事件，不虚假承诺“已收回邮件”。
3. **RFC 8058 一键退订重复触发会怎样？**
   接口无需登录或 Cookie，使用专用签名退订令牌，幂等处理；重复重放返回成功，但仅保留一条有效退订事件。
4. **隐私删除会解除抑制清单吗？**
   不会。执行隐私退出后会擦除个人邮箱与姓名，同时保留最小不可逆哈希摘要在抑制清单中，防止后续导入再次误发。
5. **打开/点击统计准确吗？**
   默认关闭追踪。即便开启并完成披露，邮件隐私代理与安全扫描器的机器预取事件（`machine_prefetch_opens` / `machine_prefetch_clicks`）也会在 `getNewsletterMetrics` 中单独拆列，绝不当作人工阅读证明。

## 失败恢复
- 发现未自动关联的外部退信邮件，可在“退订抑制”页按 `Message-ID` 手工导入 DSN 退信回执。

## 禁止行为与脱敏反例
- **禁止**把“导出 EML 次数”或“没有收到退信”当作真实送达率汇报。
- **反例**：`{"unsubscribe_token": "raw-secret-token"}` —— 公开退订令牌禁止写入访问日志、报错详情或对外分享截图。
