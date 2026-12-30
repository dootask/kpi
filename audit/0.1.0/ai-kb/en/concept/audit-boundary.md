---
id: audit-concept-boundary-en
locale: en
feature: audit-boundary
related_tools:
  - getAuditProject
last_verified: 2026-12-29
---

# Internal Audit Scope and Boundaries

## Role Prerequisites
- Intended for audit heads, lead auditors, auditors, and reviewers within their authorized project domains.
- `getAuditProject` enforces server-side scope filtering and returns neutral `404` for unauthorized projects.

## Boundaries
1. **Internal Audit** manages engagement-scoped assurance cycles: Annual Plan -> Program Freeze -> Population & Deterministic Sampling -> Evidence & Workpapers -> Findings & Remediation -> Immutable Report Releases.
2. Clear separation from sibling modules: policy documents belong in the knowledge wiki, ongoing risk registers belong in risk control, and routine site checklists belong in inspection—internal audit only references source versions and records point-in-time test conclusions.
3. This module does not issue statutory CPA financial statement opinions or legal audit seals.

## Input Example & Expected Output
- **Input**: Call `getAuditProject` for `prj-ns-2027-001` (NS-2027-001 Procurement Payment Audit).
- **Expected**: Returns scoped project metadata, frozen program v1, 100-row population, 10-item frozen sample set, 3 accepted workpapers, and 2 findings.

## Failure Recovery
- A `404` response indicates the project does not exist or lies outside your domain role binding. Contact the audit head to verify role assignments.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Using internal audit workpapers for routine daily store inspections; asking AI to approve scopes, sign reviews, or release reports.
- **Counterexample**: An employee outside the procurement domain attempts to inspect procurement workpapers—server returns neutral `404` with zero count or title leakage.
