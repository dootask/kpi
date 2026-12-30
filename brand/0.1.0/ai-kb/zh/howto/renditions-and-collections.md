---
id: brand-howto-renditions-collections
locale: zh
feature: renditions-and-collections
related_tools:
  - previewBrandRendition
  - createBrandCollectionDraft
  - previewBrandShare
last_verified: "2026-12-29"
---

# 本地安全衍生图与活动精选集外发预检

## 角色前提
- 设计师与市场运营可预览衍生参数和创建精选集草稿、运行外发资格预检；
- 品牌管理员在 UI 复核后创建受控外链门户。

## 操作步骤
1. **衍生边界预检**：对 PNG/JPEG 素材版本调用 `previewBrandRendition`，检查源图格式是否在白名单内、总像素是否低于安全预算，以及是否命中同参数摘要去重。
2. **组建活动精选集**：通过 `createBrandCollectionDraft` 锁定具体素材版本（如 Logo v2、保温杯主图 v1 + 商城主图 800×800 预设）。
3. **外发资格逐项预检**：调用 `previewBrandShare` 检查目标用途、地域与媒介下每一项是否具备单一有效再分发许可。

## 输入例与预期
- **输入例**：`previewBrandRendition(id="asv_cup_v1", preset_id="prs_ecom_800")`
- **预期**：返回 `eligible: true`、源图 4000×3000 像素预算通过、目标精确 800×800 及 `params_digest`。

## 失败恢复
- 若对 PSD/AI 源文件预检返回 `eligible: false`：属预期安全边界，请保留原件下载并上传独立 PNG/JPEG 配套预览图。
- 若超像素原图被拒绝：先在本地设计工具导出合理分辨率版本后再入库。

## 禁止行为与脱敏反例
- **禁止**：AI 直接调用 `createBrandShare` 对外生成链接、获取或生成访问口令。
- **脱敏反例**：请勿在精选集说明中写入外部客户真实手机号或未脱敏的私人邮箱。
