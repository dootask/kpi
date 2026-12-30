---
id: insurance-howto-first-claim-import
locale: en
feature: onboarding-policy-and-claim
related_tools:
  - createInsurancePolicyDraft
  - previewImport
  - createInsuranceIncidentDraft
  - previewIncidentCoverage
last_verified: 2026-12-29
---

# Quick Start: Policy Onboarding, Batch Import Preview, and Incident Reporting

## Role Preconditions
- Claim handlers (`handler`) draft policies and report incidents; independent reviewers (`reviewer`) verify wording and activate terms.

## Steps
1. **Draft or Renew Policy**: Call `createInsurancePolicyDraft` with policy code, insurer, insured entity, coverage window, currency, and limits. Pass `renew: true` to create `term_no + 1` without modifying prior terms.
2. **Batch Import Preview**: Call `previewImport` to validate CSV/JSON rows line-by-line. Only error-free batches can be committed by authorized staff, preventing partial formal records.
3. **Dual-Review Activation**: A different reviewer verifies the original wording before activation; self-verification is blocked.
4. **Report Incident & Match Policies**: Call `createInsuranceIncidentDraft` with minimal facts, then call `previewIncidentCoverage` to inspect matching active and expired policies.

## Example & Expected Result
- Input: `createInsurancePolicyDraft` with `policy_code: "BX-2027-C02"`, `insurer: "Donghai Property Insurance (Demo)"`, `insured_ref: "Lanchuan Equipment Mfg."`, `start_at: "2027-01-01T00:00:00Z"`, `end_at: "2027-12-31T23:59:59Z"`.
- Expected: Returns a `draft` policy term awaiting independent review.

## Failure & Recovery
- Reusing an `Idempotency-Key` with a different payload returns `409 IDEMPOTENCY_PAYLOAD_MISMATCH`; use a fresh key for new payloads.
- End date earlier than start date returns `400 INVALID_POLICY_TERM`.

## Forbidden Actions & Redacted Counterexample
- AI assistants must never bypass dual-review to activate policies or commit batch imports.
- Redacted example: Use generalized site names (e.g. "Suzhou Warehouse #2 East") rather than personal addresses.
