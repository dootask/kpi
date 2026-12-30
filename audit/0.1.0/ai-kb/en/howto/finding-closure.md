---
id: audit-howto-finding-closure-en
locale: en
feature: finding-closure
related_tools:
  - listAuditFindings
  - getAuditMetrics
last_verified: 2026-12-29
---

# Finding Fact-Check, Remediation Verification, Risk Acceptance, and Reopening

## Role Prerequisites
- Auditors, reviewers, and auditees query scoped findings (`listAuditFindings`) and metrics (`getAuditMetrics`).
- AI only explains closure gates and summarizes progress; all state-changing approvals remain human-only.

## Steps
1. **Fact Confirmation / Objection**: Auditees confirm facts or submit objections with supplemental notes without altering audit conclusions or auto-closing findings.
2. **Action Assignment & Submission**: Lead auditors assign interim/long-term actions with immutable `original_due`; action owners submit completion evidence idempotently.
3. **Independent Verification & Auto-Closure**: A verifier distinct from the action owner reviews evidence; failed verifications return actions to remediating; passing all active actions auto-closes the finding within the same transaction.
4. **Risk Acceptance**: Authorized risk acceptors sign a written rationale and expiry date; tracked separately from remediation completion.
5. **Recurrence Reopening**: Closed findings may be reopened with recurrence evidence while preserving the original closure conclusion.

## Input Example & Expected Output
- **Input**: Call `getAuditMetrics` for `prj-ns-2027-001` as of `2026-12-29`.
- **Expected**: 1 on-time verified, 1 late verified, 1 approved extension still open -> original-due on-time rate `1/3 (33.33%)`.

## Failure Recovery
- Attempting to close a project with open findings returns HTTP `422` with `blockingItems`; resolve each item before retrying closure.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Self-verifying one's own remediation action; hiding overdue actions via extensions; aborting a project after report release.
- **Counterexample**: Asking AI to mark a finding `closed` directly—closure is exclusively driven by independent verification or authorized risk acceptance in the UI.
