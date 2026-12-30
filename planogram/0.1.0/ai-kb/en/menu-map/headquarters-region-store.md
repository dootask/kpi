---
id: planogram-menu-map-roles
locale: en
feature: workspace-navigation
related_tools:
  - listDisplayStores
  - listDisplayVisits
  - getPlanogramMetrics
last_verified: 2026-12-29
---

# HQ, Regional, and Store Workspace Navigation

## Role Prerequisites
- Bilingual workspace UI with strict server-side filtering by workspace, domain, role, and region bindings.

## Five Workspace Views
1. **Planograms**: Manage stores, millimeter fixtures/shelves/slots, display items, versioned planograms, SVG shelf view + accessible slot table, capacity validation, review/publish/withdraw, and store assignments.
2. **Store Tasks**: Manage visit schedules and track visits across assigned, in-progress, submitted, reviewing, completed, and paused states, including reassignment and CSV/ZIP exports.
3. **Visit Capture**: Perform slot-by-slot audits, upload overview/detail photos, draw normalized `0..1` annotations, manage account-isolated 100 MB offline draft queues, and submit visits.
4. **Remediation & Verify**: Track display issues, upload fix photos, process HQ exemption approvals, and run independent supervisor verification with side-by-side photo comparison.
5. **Regional Board**: Review raw vs. post-fix compliance trends, missing must-have items, unverified slots, and incomplete visit counts by region and store.

## Scope Examples
- HQ Admin: Full region visibility via `listDisplayStores` and `getPlanogramMetrics`.
- Regional Supervisor: Restricted to assigned regions in `listDisplayVisits` and file downloads; out-of-scope IDs return neutral `404`.
- Store Executor: Scoped to assigned store visits; cannot self-approve exemptions or self-verify fixes.

## Failure & Recovery
- If access is denied, ask an HQ merchandising administrator to check role and region bindings in Settings.

## Prohibited Actions & Redacted Example
- Global host `search:` protocol is intentionally not registered; use in-workspace filters only.
- Redacted example: Demo profiles use fictional names (`Bai Zhi`, `Zhao Hang`, `Qian Yue`, `Jiang Ning`) with zero production PII.
