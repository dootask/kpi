---
id: brand-howto-font-license
locale: zh
feature: font-license-policy
related_tools:
  - listBrandLicenseAlerts
  - createBrandLicenseDraft
  - getBrandAsset
last_verified: "2026-12-29"
---

# 字体使用策略、内部具名席位与版权告警

## 角色前提
- 版权复核人管理许可证复核与字体使用策略；
- 设计师可在具名内部席位范围内下载已授权字体原件。

## 操作步骤
1. **核查风险告警**：调用 `listBrandLicenseAlerts` 查看即将到期许可、未复核许可、字体席位满额及外链风险引用。
2. **登记与复核许可**：通过 `createBrandLicenseDraft` 录入字体许可（如 `seat_limit=5`、`redistribution_allowed=false`），由非创建人的版权复核人在 UI 核对原件后复核生效。
3. **区分三类独立字体权限**：内部设计使用（按具名席位计数）、数字端嵌入、对外分发字体原件彼此独立；字体包仅存元数据，绝不自动安装或注入公开外链页面。

## 输入例与预期
- **输入例**：`listBrandLicenseAlerts()`
- **预期**：返回按风险等级排序的临期许可（如 `LIC-IMG-2027`）与待复核许可列表。

## 失败恢复
- 第 6 位设计师下载 5 席位字体时收到 `403 FONT_SEAT_LIMIT_REACHED`：请联系版权管理员增购席位或回收离职成员席位。
- 精选集误加入字体原件导致外发预检阻断：移除字体原件，改为要求外部供应商自行采购字体授权或使用转曲稿件。

## 禁止行为与脱敏反例
- **禁止**：AI 自行推定法律授权结论、批准版权许可，或尝试将禁止再分发的字体打包进公开外链。
- **脱敏反例**：切勿将字体授权密钥或供应商真实结算账号粘贴在备注字段。
