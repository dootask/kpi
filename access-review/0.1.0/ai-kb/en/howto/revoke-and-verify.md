---
id: access-review-howto-revoke-verify-en
locale: en
feature: revoke-and-verify
related_tools:
  - listRevocationTasks
  - getPermissionSnapshot
last_verified: 2026-12-29
---

# Multi-Path Revocation Execution and Independent Re-Verification

## Role Prerequisites
- IT executors query `listRevocationTasks` to claim tasks and report removed paths; independent verifiers (distinct from the executor) validate revocation results against complete follow-up snapshots.

## Steps
1. Campaign owners generate a controlled IT execution list covering finalized revoke/downgrade decisions (unresolved conflicts are excluded).
2. IT executors (e.g., Yao Sen) claim the task with an external ticket reference (e.g., `ITSM-2027-0188`), remove every inheritance path in the target system, and report `reported_done`.
3. Independent verifiers (e.g., Ye Qiao) check `getPermissionSnapshot` to ensure the new snapshot is complete (`isComplete: true`), then submit verification in the UI.
4. If any inheritance path (such as `group:历史导出组`) remains in the snapshot, verification returns `failed` and returns the task to IT for remediation.

## Example Input & Expected Output
- **Input**: Call `listRevocationTasks` with `campaign_id = cmp-2027-q1`.
- **Expected**: Displays Gu Feng's export task showing `requiredPaths: ["group:采购组","group:历史导出组"]` alongside `removedPaths`.

## Failure Recovery
- If verification returns `unknown` because a partial departmental snapshot was referenced, upload a complete system snapshot (`isComplete: true`) and re-verify. If `403` is returned, hand off verification to an independent verifier.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: IT executors self-verifying their own revocation tasks; treating absent records in partial snapshots as revocation proof; AI automatically revoking external ACLs or approving verification.
- **Counterexample**: Removing only `group:采购组` while leaving `group:历史导出组` intact causes independent verification to fail (`failed`) and excludes the task from revocation completion.
