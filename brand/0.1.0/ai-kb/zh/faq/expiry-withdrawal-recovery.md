---
id: brand-faq-expiry-withdrawal
locale: zh
feature: expiry-withdrawal-recovery
related_tools:
  - listBrandLicenseAlerts
  - getBrandAsset
  - getJob
last_verified: "2026-12-29"
---

# 常见问题：到期失效、版本撤回、计次与恢复

## 角色前提
适用于品牌管理员、版权审核人及市场外发操作员。

## 常见问答与处理步骤
1. **3 月 31 日建好的外链和衍生图，4 月 1 日为何被拒下载？**
   - 每次外部下载都会实时重验版权到期日与撤销状态，绝不因之前生成过衍生图或已持有短会话而绕过版权限制。
2. **外链 GET 页面刷新或断点重试会重复扣下载次数吗？**
   - 不会。`GET /public/brand/{token}` 仅返回脱敏投影，不消耗次数；`POST` 下载按事务预留次数，同一 `request_key` 重试幂等复用不重扣。
3. **撤回 Logo v1 后，旧外链会自动换成 v2 吗？**
   - 绝不会静默替换。旧外链对 v1 的新下载请求会被立即拒绝并提示管理员替代版本，需由管理员显式更新精选集或签发新外链。
4. **已撤销外链能远程销毁合作伙伴电脑里已下载的文件吗？**
   - 不能。系统只能阻止后续新请求，已离线下载的副本无法远程收回，须线下同步合规通知。

## 失败恢复
- 衍生任务若因重启中断，服务启动后会自动补扫并按 `params_digest` 去重恢复，可通过 `getJob` 查询进度。

## 禁止行为与脱敏反例
- **禁止**：手工修改数据库中的 `share_downloads` 计数或篡改历史 `download_grants` 版本号。
- **脱敏反例**：排查问题时仅提供 `request_id` 与外链记录 ID（如 `shr_xxx`），严禁在工单中泄露外链明文 token 或口令。
