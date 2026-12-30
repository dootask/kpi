---
id: brand-concept-dam-rights
locale: zh
feature: dam-brand-rights
related_tools:
  - getBrandAsset
  - listBrandAssets
  - listBrandLicenseAlerts
last_verified: "2026-12-29"
---

# 品牌素材库定位与“有文件不代表有授权”原则

## 角色前提
适用于所有工作台成员、设计师、品牌管理员、法务版权审核人与市场使用者。

## 核心概念边界
1. **与云盘/商品资料/审稿的分工**：云盘负责通用文件存储，商品资料负责 SKU 属性，审稿负责批注；品牌素材库（DAM）专注治理“哪一版素材可用于哪个场景、能发给谁、有效期到哪天、应输出什么规格”。
2. **有文件不代表有授权**：文件上传进库后默认处于未复核状态，**未知授权默认禁止外发**。
3. **单一明确授权路径**：当素材绑定多张许可证时，系统会查找**同一张**同时满足当前日期、地域、媒介与再分发权的已复核许可，绝不跨多张许可拼凑出更宽权利。

## 查询步骤与示例
- **步骤**：调用 `listBrandAssets` 按类型与授权状态筛选，再用 `getBrandAsset` 查看版本历史与关联许可摘要。
- **输入例**：`listBrandAssets(type="photo", license_status="verified")`
- **预期结果**：返回已通过版权复核的照片列表，含 `license_summary` 与 `external_allowed` 标记（不直接流式返回原件）。

## 失败恢复
- 若 `getBrandAsset` 返回 `404 ASSET_NOT_FOUND`，说明素材不存在或不在当前工作区/业务域范围内，请核对编码。

## 禁止行为与脱敏反例
- **禁止**：AI 或成员绕过版权核验直接向外部渠道发送未复核素材，或将授权标注当作正式法律意见。
- **脱敏反例**：请勿在咨询中粘贴外部供应商真实合同全文或身份证号；仅提供许可编码（如 `LIC-IMG-2027`）与到期日期即可。
