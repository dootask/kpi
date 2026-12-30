---
id: vuln-faq-sla-recurrence-recovery
locale: zh
feature: metrics-and-sla
related_tools:
  - getVulnMetrics
  - getDashboard
last_verified: "2026-12-29"
---

# SLA 降级、延期、复发周期与统计口径 FAQ

## 角色前提
- 所有已授权角色均可调用 `getVulnMetrics` 与 `getDashboard` 查看自身授权系统范围内的脱敏统计。

## 常见问题与口径
1. **为什么降低漏洞优先级后，依然显示“已逾期”？**
   首次分流后系统会冻结 `original_sla_due`。后续调低业务优先级必须留存理由，且绝不自动推迟到期日或清除已逾期标记。
2. **批准 SLA 延期会影响“原期限准时率”吗？**
   不会。延期仅更新当前有效期限并留存 `sla_extensions` 记录；`on_time_rate_pct` 始终以冻结的 `original_sla_due` 作为分母与准时判定口径，避免美化报表。
3. **风险接受和误报是否计入平均修复耗时（MTTR）？**
   不计入。`mttr_hours` 仅统计经独立复测确认 `resolved` 的修复周期，风险接受（`accepted_risk`）与误报（`false_positive`）均单列展示。
4. **风险接受到期或已修复漏洞再次被扫出如何处理？**
   - 风险接受过期后由后台任务自动标记 `expired` 并将实例回流为 `triaged`。
   - 已修复实例再发现（或手工重开）会递增 `cycle_no`（例如 1→2），永久保留 `first_seen` 与历史周期修复耗时。

## 失败恢复
- 若服务重启后发现导入中断或过期豁免尚未刷新，后台任务与读取路径会自动补扫，切勿手工修改 SQLite 数据库文件。

## 禁止行为
- 禁止通过拆分新建“全新漏洞”清零账龄；禁止跨授权范围查询未授权系统的主机或漏洞计数。
