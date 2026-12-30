---
id: vuln-howto-retest-and-exception
locale: en
feature: retest-and-exceptions
related_tools:
  - getVulnScan
  - getVulnInstance
  - listVulnInstances
last_verified: "2026-12-29"
---

# Independent Retesting and False Positive / Risk Acceptance Boundaries

## Role Prerequisites
- Fixers submit change references and fix evidence; independent verifiers (`verifier_id != fix_submitter_id`) verify closure; independent security approvers (`approver_id != requester_id`) review exceptions.

## Steps
1. After patching, the fixer submits fix evidence so the instance moves to `pending_retest`.
2. Call `getVulnScan` to inspect follow-up scan scope:
   - **Partial scans** missing an active instance never alter its status.
   - **Complete scans with coverage proof** missing an instance generate a retest suggestion only — they never auto-close to `resolved`.
3. An independent verifier opens the instance under **Retest & Exc**, records coverage proof, and selects `passed` (closes as `resolved`) or `failed` (returns to `remediating`).
4. False positives (`new`/`triaged` only) and time-bound risk acceptances (with compensating controls and expiration date) must be reviewed by a separate security approver.

## Sample Input & Output
- Input: `getVulnScan({ id: "scan-oms-c-retest" })`
- Expected: Returns `is_complete_scope: true`, `coverage_proof`, and `suggested_retest_count`.

## Recovery
- If a fixer attempts self-verification, the server rejects with `403 self_verification_forbidden`; assign an independent verifier to complete verification.

## Prohibited Actions & Anti-Examples
- **Anti-example**: Treating absence from a partial scan as proof of remediation, or counting `accepted_risk`/`false_positive` as resolved.
- AI assistants must never verify fixes, approve exceptions, or revoke exceptions.
