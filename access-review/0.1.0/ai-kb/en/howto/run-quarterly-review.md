---
id: access-review-howto-quarterly-review-en
locale: en
feature: run-quarterly-review
related_tools:
  - previewReviewCampaign
  - listMyReviewItems
last_verified: 2026-12-29
---

# Running a Quarterly Two-Stage Access Review with Self-Review Routing

## Role Prerequisites
- Campaign owners create drafts and call `previewReviewCampaign` to detect routing conflicts; managers and resource owners inspect assigned items via `listMyReviewItems` and record decisions in the UI.

## Steps
1. Select a registered system (e.g., `ERP-DEMO`) and committed baseline snapshot (`Q1-BASE`), create a campaign draft, and enable two-stage review.
2. Call `previewReviewCampaign` to inspect two blocking lists:
   - **Self-Review Conflicts**: When manager Zhou Ming holds an approval entitlement himself, a non-self substitute reviewer (e.g., Lu Yan) must be assigned; until assigned, the item cannot be decided and never auto-retains.
   - **Ownerless Service Accounts**: Accounts such as `svc-report-demo` enter the unclaimed anomaly queue.
3. Start the campaign to freeze the baseline denominator. Low-risk items support batch decisions, whereas high-risk entitlements forbid batch retention and require individual justification.
4. Contradictory manager and resource-owner decisions enter the conflict queue for independent resolution before any revocation task is generated.

## Example Input & Expected Output
- **Input**: Call `previewReviewCampaign` on `cmp-2027-q2-draft`.
- **Expected**: Lists `selfReviewConflicts` (Zhou Ming) and `missingOwnerItems` (`svc-report-demo`) without auto-retaining either.

## Failure Recovery
- On `422 SELF_REVIEW_SUBSTITUTE_REQUIRED`, assign a valid substitute via delegation; on `422 HIGH_RISK_BATCH_RETAIN_FORBIDDEN`, decide each high-risk entitlement individually in the review drawer.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Self-reviewing one's own entitlements or service accounts one controls; allowing AI agents to submit certification decisions or batch-retain high-risk access.
- **Counterexample**: Zhou Ming attempting to retain `ri-q1-zhouming` receives a strict `403` rejection.
