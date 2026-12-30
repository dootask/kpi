---
id: planogram-faq-compliance-and-recovery
locale: en
feature: compliance-metrics-recovery
related_tools:
  - getPlanogramMetrics
last_verified: 2026-12-29
---

# Compliance Formulas, Denominator Rules, and Recovery FAQ

## Role Prerequisites
- HQ Operations, Regional Supervisors, and Store Managers; metrics strictly respect region permissions.

## Key Questions
1. **Raw vs. Post-Fix Compliance**: Raw compliance permanently reflects first-visit pass rate (e.g., 4/6 = `66.67%`). Verified remediations update post-fix compliance without overwriting raw history.
2. **Missing Photo on Required Slot**: Marked `unverified`, included in the applicable denominator, excluded from pass numerator, and reported separately as unverified slots.
3. **Approved Exemptions**: Only HQ-approved `visit_exemptions` remove a slot from the applicable denominator (e.g., 4/5 = `80.00%`), while preserving the pre-approval baseline and approval reason.
4. **Incomplete or Paused Visits**: Listed separately from submitted visit denominators; unchecked slots are never counted as passing.

## Query Example
- Call `getPlanogramMetrics` with `{"region_id": "east-china"}`
- Expected: `raw_compliance_pct`, `post_fix_compliance_pct`, `missing_must_have_count`, `unverified_slot_count`, `incomplete_visit_count`, and per-store breakdown.

## Failure & Recovery
- Pending async export jobs resume automatically on restart; audit logs and file digests allow integrity checks after backup recovery.

## Prohibited Actions & Redacted Example
- Unauthorized regions cannot enumerate store counts or photos.
- Redacted example: Trend exports use store codes such as `SH-CN-01` rather than personal contact information.
