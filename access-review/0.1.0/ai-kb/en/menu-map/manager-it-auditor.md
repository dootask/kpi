---
id: access-review-menu-map-en
locale: en
feature: manager-it-auditor-navigation
related_tools:
  - getMe
  - getDashboard
  - listReviewSystems
  - listMyReviewItems
  - listRevocationTasks
  - getPermissionReviewMetrics
last_verified: 2026-12-29
---

# Role Navigation and Column Permission Map

## Role Prerequisites
- Start with `getMe` and `getDashboard` to identify the signed-in user's business domain and roles (campaign owner, manager, resource owner, IT executor, independent verifier, or audit observer).

## Five Workspace Views
1. **Campaigns**: Monitor progress, separated coverage/revocation rates, routing previews, campaign launch, IT execution list generation, close gates, and formal abort (`listReviewSystems`, `getPermissionReviewMetrics`).
2. **My Reviews**: Grouped by employee or system for managers and resource owners with individual high-risk certification, self-review substitute alerts, and conflict resolution (`listMyReviewItems`).
3. **Revocations & Verification**: Distinct action controls for IT executors (claim ticket + report removed paths) and independent verifiers (verify against complete snapshots), avoiding any misleading shared "Done" button (`listRevocationTasks`).
4. **Accounts & Drift**: Controlled systems, CSV snapshot import preview/commit, terminated/ownerless/expiring anomalies, and drift supplemental review launch.
5. **Reports & Settings**: Separate-denominator compliance metrics, PII-masked CSV export, append-only audit log, versioned templates, and role bindings.

## Quick Demo Entry
- The seeded demo workspace "Yuanhang Trade" includes `ERP-DEMO` snapshot `Q1-BASE` and campaign `AR-2027-Q1`, demonstrating Gu Feng's dual-path revocation, Zhou Ming's self-review routed to substitute Lu Yan, and Bai Lan's time-boxed exception.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Auditors submitting certification or revocation actions; AI agents downloading raw employee lists.
- **Counterexample**: Audit observer Shen Ning sees masked account identifiers in snapshots and exports restricted strictly to authorized domains.
