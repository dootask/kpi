---
id: sop-menu-map-roles-en
locale: en
feature: sop-roles-navigation
related_tools:
  - listProcedures
  - listPendingSopAcks
  - getSopRun
  - getSopMetrics
last_verified: 2026-12-29
---

# SOP Role Navigation & Workspace Menu Map

## Role Prerequisites
- The workspace provides five top-level views: **Procedures | Pending Acks | My Runs | Exceptions & Review | Metrics**, tailoring actions by verified role.

## Role-to-View Guide
1. **Procedure Owner (e.g., Chen Lu)**:
   - Views: **Procedures** to author DAG steps, validate, and submit new versions; **My Runs** to configure schedules and launch runs.
   - Read tools: `listProcedures`, `getSopRun`.
2. **Version Publisher (e.g., Xie Yun)**:
   - Views: **Procedures** to inspect diffs (e.g., 3 min → 5 min sanitization), approve, publish, or execute emergency withdrawals.
3. **Role Executor (e.g., Gu Ning / Backup Ma Chen)**:
   - Views: **Pending Acks** to personally sign new versions; **My Runs** to record measurements/photos step by step and initiate shift handoffs.
   - Read tools: `listPendingSopAcks`, `getSopRun`.
4. **Observation Reviewer (e.g., Xie Yun)**:
   - Views: **Exceptions & Review** to perform dual sign-offs, review deviations, and complete final run verification; **Metrics** to review denominator-separated coverage and completion rates.
   - Read tools: `getSopMetrics`.

## Example Input & Expected Output
- **Input**: Call `listProcedures`, `listPendingSopAcks`, and `getSopMetrics` for the Qinghe Bakery Hongqiao demo site.
- **Expected**: Returns `SOP-KD-001` v1/v2 catalog, pending acknowledgements, and 80% completion rate with cancelled runs separated.

## Failure Recovery
- If an action is disabled or returns `403`, verify active role bindings and site role assignments with an administrator.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Allowing AI to invoke human-gated publish, acknowledge, dual sign-off, withdraw, or completion endpoints; referencing unlisted tools.
- **Counterexample**: An executor without `version_publisher` attempting to publish a version receives `403 Forbidden`.
