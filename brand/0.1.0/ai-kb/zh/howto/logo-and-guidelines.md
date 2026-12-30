---
id: brand-howto-logo-guidelines
locale: zh
feature: logo-and-guidelines
related_tools:
  - createBrandAssetDraft
  - createBrandGuidelineDraft
  - listBrandAssets
  - getBrandAsset
last_verified: "2026-12-29"
---

# 快速开始：Logo 版本治理与 VI 规范发布

## 角色前提
- 设计师可创建素材草稿与规范草稿；
- 独立品牌审核人（非作者本人）负责审核通过与激活推荐版；
- 品牌负责人负责发布 VI 规范。

## 操作步骤
1. **收录 Logo 草稿**：在「素材库」上传通过安全校验的矢量 SVG 原件（系统自动拦截 `<script>`、外链与事件属性），通过 `createBrandAssetDraft` 登记编码与系列信息。
2. **审核与激活**：作者送审后，由独立品牌审核人批准并激活为 `active` 推荐版，旧版自动转为 `superseded`，历史下载记录继续永久指向旧版。
3. **维护 VI 规范**：在「品牌规范」通过 `createBrandGuidelineDraft` 起草品牌色值、安全留白、正负形与禁用样例，经品牌负责人发布生效。

## 输入例与预期
- **输入例**：`createBrandAssetDraft(code="BR-LOGO-V", title="禾光生活 Logo 竖版", type="logo")`
- **预期**：创建 `draft` 状态素材草稿并返回同域摘要去重检查结果。

## 失败恢复
- 若上传 SVG 报 `422 UNSAFE_SVG`，说明矢量文件包含脚本、`onload` 事件或外部链接，请在设计软件中清除脚本并转轮廓后重新导出。
- 若审核报 `403 SELF_REVIEW_FORBIDDEN`，请转交其他品牌审核人完成独立复核。

## 禁止行为与脱敏反例
- **禁止**：AI 自动激活推荐版或发布 VI 规范；禁止用低分辨率位图 PNG 强行放大冒充矢量 Logo 原件。
- **脱敏反例**：演示数据“禾光生活 / 顾禾 / 沈清”为虚构样本，正式发布前请替换为本组织真实品牌规范。
