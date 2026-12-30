---
id: newsletter-howto-subscriber-import
locale: zh
feature: subscriber-import
related_tools:
  - previewSubscriberImport
last_verified: "2026-12-29"
---

# 历史名单 CSV 导入与隔离队列操作指南

## 角色前提
- 预检（`previewSubscriberImport`）：订阅管理员、市场编辑或 AI 助手可协助预检坏行、缺依据行与抑制冲突。
- 正式提交导入：仅限授权管理员在界面确认来源证明后执行，不授 AI 直接落库。

## 操作步骤
1. 准备 UTF-8（可带 BOM）CSV，包含列：`email,display_name,locale,lists,source,proof_ref`。
2. 调用 `previewSubscriberImport` 提交 CSV 内容与默认隐私声明版本。
3. 检查预检结果中的四类计数：合规可发（`valid_rows`）、隔离队列（`quarantine_rows`）、退订/抑制跳过（`skipped_rows`）及格式错误（`error_rows`）。
4. 管理员在界面核对后勾选责任确认并提交批次。

## 输入示例
```csv
email,display_name,locale,lists,source,proof_ref
lin.xin+design@QINGSHAN.INVALID,林新,zh-CN,qingshan-weekly,design_salon_2027,checkin-20270301
liuan@qingshan.invalid,刘安,zh-CN,brand-focus,offline_excel,manual-proof
noproof@qingshan.invalid,无证明订户,zh-CN,qingshan-weekly,legacy_sheet,
```

## 预期结果
- `lin.xin+design@QINGSHAN.INVALID` 归一化为 `lin.xin+design@qingshan.invalid`（保留点号与 `+design`）并标记为合规可发。
- `liuan@qingshan.invalid` 因工作区已退订被强制标记为 `skip_unsubscribed`，不会通过换到 `brand-focus` 名单被复活。
- `noproof@qingshan.invalid` 因缺少 `proof_ref` 自动进入 `quarantine` 隔离队列，无法进入发信快照。

## 失败恢复
- 单次导入超 1 万行或 10 MB 会返回 413，请按批次拆分后导入。
- 坏行不会污染整批有效数据，修正后重新预检即可。

## 禁止行为与脱敏反例
- **禁止**伪造 `proof_ref` 绕过隔离队列，或尝试通过换名单覆盖工作区退订记录。
- **反例**：切勿在工单或提示词中粘贴真实客户完整邮箱表，示例统一使用 `.invalid` 虚构地址。
