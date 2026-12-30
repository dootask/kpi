---
id: insurance-concept-policy-incident-claim
locale: en
feature: policy-incident-claim-boundaries
related_tools:
  - getInsurancePolicy
  - getInsuranceClaim
  - previewIncidentCoverage
last_verified: 2026-12-29
---

# Policy Terms, Coverages, Incidents, Claims, Estimates, and Settlements

## Role Preconditions
- Claim handlers, incident owners, document coordinators, independent claim reviewers, and finance receipt verifiers.

## Core Distinctions
1. **Policy Terms & Renewals**: Each policy year is a distinct term. Renewals always create a new `term_no` without modifying historical terms. An `expired` policy never blocks claims for incidents that occurred within its active coverage window.
2. **Coverages & Endorsements**: Each term holds coverages with per-event, sublimit, and aggregate caps, deductible rules, and payout ratios. Endorsements are versioned append-only records.
3. **Incidents & Multi-Policy Claims**: A single incident can link to multiple candidate policies, requiring explicit allocation notes rather than double-counting recovery. Out-of-term or late-reported incidents are flagged for manual review and are never auto-denied.
4. **Estimates vs. Settlements**: Estimates are clearly marked "Estimate Pending Insurer Determination" and never consume policy limits. Only dual-reviewed confirmed settlements backed by formal insurer documents consume limits atomically.

## Steps & Example
- Call `getInsurancePolicy` with `id: "pol_bx2027_c01"` to check policy `BX-2027-C01` (CNY 50,000.00 aggregate limit, CNY 30,000.00 remaining).
- Call `getInsuranceClaim` with `id: "clm_sg2027_004"` to inspect the warehouse water damage claim stage, documents, and redacted timeline.
- Expected: Returns policy and claim projections with beneficiary/injury details filtered according to the caller's isolated privacy scope.

## Failure & Recovery
- Unauthorized access to sensitive files returns a neutral `404`. Discrepancies in policy wording must be corrected via endorsements rather than mutating verified terms.

## Forbidden Actions & Redacted Counterexample
- Never present system estimates as insurer commitments; never attempt to infer protected injury counts without explicit privacy authorization.
- Redacted example: Demo data uses fictional entity "Lanchuan Equipment Manufacturing"; never store real medical records or personal bank accounts in general notes.
