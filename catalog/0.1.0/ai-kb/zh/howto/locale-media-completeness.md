---
id: catalog-locale-media-completeness.howto
title: 多语言回退、媒体版权校验与精确完整度分母
type: howto
feature: catalog
locale: zh
related_tools: [validateProduct, saveProductLocaleDraft, getProduct]
last_verified: "0.1.0"
---

# 多语言回退、媒体版权校验与精确完整度分母

## 角色前提
资料维护人、翻译专员（translator）或资料管理员可编辑多语言草稿与执行校验。

## 操作步骤
1. **查看回退预览**：调用 `getProduct` 并传入 `preview_locale=en-US` 时，若某属性尚未翻译，预览会明确标记 `is_fallback: true` 并展示 `zh-CN` 基线文本供参考。
2. **保存目标语言草稿**：调用 `saveProductLocaleDraft` 维护英文标题、安全富文本描述与 SKU 英文材质。
3. **执行渠道结构校验**：调用 `validateProduct` 指定目标渠道（如 `EXPORT_CATALOG` 外贸目录），系统按“已满足适用必填项 / 全部适用必填项”计算精确完整度。
4. **定位缺项与版权阻断**：在“待补资料”看板查看具体缺失的 SKU（如 `CUP-G-500` 缺主图）或授权已过期的外部素材引用。

## 输入示例
```json
{
  "channel_code": "EXPORT_CATALOG"
}
```

## 预期结果
例如 `SPU-CUP-001` 含 4 个活跃 SKU，外贸目录固定要求每 SKU 英文标题、英文材质与主图共 12 项；当仅松绿 500ml 缺主图时，返回 `satisfied_count: 11`、`total_count: 12`、`completeness_pct: 91.67`、`pass: false`，并明确定位 `CUP-G-500` 缺少 `primary_image`。

## 失败恢复
- 若某 SKU 英文材质未填写，即使预览展示了中文回退，校验分子仍不会增加，请补录真实英文材质后重新校验。
- 若主图外部素材授权状态为 `expired` 或 `revoked`，基础资料仍可编辑保存，但须更换有效本地上传图或续期授权后才能通过渠道导出校验。

## 禁止行为与脱敏反例
- **禁止**利用基线语言回退冒充目标语言翻译已完成。
- **禁止**在富文本详情中嵌入 `<script>`、`<iframe>` 或外部追踪像素，服务端安全白名单会自动剔除不安全标签。
