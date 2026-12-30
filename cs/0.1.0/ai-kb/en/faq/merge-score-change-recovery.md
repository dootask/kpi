---
id: cs-faq-merge-score-change-recovery
locale: en
feature: governance-and-recovery
related_tools:
  - getCustomerHealthHistory
  - listCsCustomers
  - listCsRenewals
last_verified: 2026-12-29
---

# FAQ: Account Merge, CSM Handoff, Scorecard Versioning, and Recovery

## Target Roles
- CSM, CS Lead, Workspace Administrator.

## Frequently Asked Questions
1. **Can merging accounts lose service instances or create merge cycles?**
   - No. The server rejects self-merges and cyclic targets, marks the source customer `merged`, keeps its alias record, and re-parents all service instances and history to the target customer.
2. **Does handing off an account to a new CSM rewrite historical performance ownership?**
   - No. Preview mode shows all pending plans, open actions, and active renewal cycles. Executing handoff updates current ownership only while preserving historical owner snapshots on past milestones, touchpoints, and health snapshots.
3. **Does publishing a new scorecard alter historical health scores?**
   - No. Historical snapshots remain bound to the scorecard version active when they were captured.
4. **How do I correct a mistyped metric observation?**
   - Submit a new observation with the same `source_key`; the server appends an incremented `revision_no` without deleting prior audit history.
5. **What happens when a service period expires while paperwork is still pending?**
   - The renewal cycle stays in `pending_confirmation` rather than auto-marking `churned`.

## Forbidden Actions & Sanitized Counterexample
- Never edit SQLite directly to mutate historical snapshots or audit logs.
- Sanitized example: Handoff previews summarize account codes and counts without leaking masked contact details.
