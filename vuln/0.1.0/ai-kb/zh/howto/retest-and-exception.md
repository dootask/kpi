---
id: vuln-howto-retest-and-exception
locale: zh
feature: retest-and-exceptions
related_tools:
  - getVulnScan
  - getVulnInstance
  - listVulnInstances
last_verified: "2026-12-29"
---

# 独立复测核验与误报/风险接受边界

## 角色前提
- 修复人负责提交修复变更单与证据；独立复测人（须与修复提交人不同）负责最终核验；安全审批人（须与例外申请人不同）负责误报与风险接受审批。

## 操作步骤
1. 修复完成后，修复人在实例详情中点击「提交修复证据」，实例进入 `pending_retest`。
2. 调用 `getVulnScan` 检查后续扫描是否为「完整范围扫描」且附带覆盖证明：
   - **部分范围扫描**未检出时，系统仅记录未再观察事件，绝不改变实例修复状态。
   - **完整范围扫描 + 覆盖证明**未检出时，系统生成「待复测建议」，仍须独立复测人人工确认。
3. 独立复测人在「复测例外」页打开实例，填写覆盖证明清单与核验结论：通过则关闭为 `resolved`，失败则退回 `remediating`。
4. 确需申请误报（仅限 `new/triaged`）或限期风险接受（须填到期日与补偿控制）时，由审批人在「复测例外」页独立审核。

## 输入与预期示例
- 输入：`getVulnScan({ id: "scan-oms-c-retest" })`
- 预期：返回 `is_complete_scope: true`、`coverage_proof` 与 `suggested_retest_count`。

## 失败恢复
- 若修复提交人误操作尝试自验，系统返回 `403 self_verification_forbidden`，请切换至独立复测人账号完成核验。

## 禁止行为与脱敏反例
- **反例（错误认知）**：将「部分扫描未出现」当作「漏洞已修复」，或将「已批准风险接受/误报」计入已修复数量。
- **严禁** AI 代替人工做出复测通过结论、批准风险接受或撤销豁免。
