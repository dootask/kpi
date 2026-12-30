---
id: insurance-howto-documents-and-deadlines
locale: en
feature: documents-supplements-deadlines
related_tools:
  - previewClaimSubmission
  - listClaimDeadlines
  - getInsuranceClaim
last_verified: 2026-12-29
---

# Claim Document Revisions, Frozen Submissions, and Timezone-Aware Deadlines

## Role Preconditions
- Handlers and document coordinators manage revisions and submission receipts; independent reviewers check documents and verify deadlines.

## Steps
1. **Maintain Versioned Revisions**: Upload documents against coverage template keys; each supplement automatically increments `revision_no` (v1 -> v2 -> v3).
2. **Preview Before Submission**: Call `previewClaimSubmission` to inspect missing checklist items, privacy scope, and checked documents ready for submission.
3. **Freeze Submission Receipt**: Recording a submission permanently freezes the exact document revision manifest; later revisions never overwrite earlier submission records.
4. **Track Manually Verified Deadlines**: Call `listClaimDeadlines` to view deadlines with explicit `timezone`, `rule_basis`, and `last_verified_on`. Extensions always preserve `original_due_at`.

## Example & Expected Result
- Input: Call `previewClaimSubmission` with `id: "clm_sg2027_004"`.
- Expected: Lists checked revisions ready to submit alongside missing items, noting that the system logs receipts only and does not automatically transmit external emails.

## Failure & Recovery
- Unchecked (`draft`) documents cannot be frozen into a submission until independently verified by another user.
- On startup, the server executes an idempotent overdue deadline scan so reminders are never missed or duplicated after restarts.

## Forbidden Actions & Redacted Counterexample
- Never treat deadline countdowns as legal guarantees of statutory limitation across jurisdictions; never overwrite prior submitted manifests.
- Redacted example: Medical summaries must be classified `injury_sensitive` and remain completely invisible to unauthorized users.
