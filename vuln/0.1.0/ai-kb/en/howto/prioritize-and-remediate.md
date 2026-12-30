---
id: vuln-howto-prioritize-and-remediate
locale: en
feature: triage-and-remediation
related_tools:
  - previewVulnTriage
  - createRemediationPlanDraft
  - listVulnSystems
last_verified: "2026-12-29"
---

# Priority Triage and Remediation Plan Drafting

## Role Prerequisites
- Security ops and system owners may call `previewVulnTriage` and `createRemediationPlanDraft` (D-tier). Final triage confirmation, owner assignment, and plan activation require human review (H-tier).

## Steps
1. Call `listVulnSystems` to verify business criticality and network exposure.
2. Call `previewVulnTriage` on a new instance to review recommended business priority, suggested SLA date, unknown metadata flags, and defensive rationale.
3. Confirm triage in the instance drawer with a documented reason to freeze the cycle's original SLA deadline.
4. Draft a multi-instance patch plan using `createRemediationPlanDraft` with target date and change reference, then activate it from **Remediation**.

## Sample Input & Output
- Input: `createRemediationPlanDraft({ title: "OMS-01 Dependency Patch Batch", instance_ids: ["inst-oms-dep-001"] })`
- Expected: Creates a `draft` plan without marking linked instances resolved.

## Recovery
- If concurrent edits return `409 Conflict`, refresh the instance `version` and retry. Unactivated drafts can be removed via **Delete Draft** with audit trail.

## Prohibited Actions
- Never generate exploit validation scripts or modify production systems automatically. Activating a remediation plan or completing a linked workspace task never auto-closes vulnerability instances.
