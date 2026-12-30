---
id: cs-howto-explain-health
locale: en
feature: health-scoring
related_tools:
  - previewCustomerHealth
  - getCustomerHealthHistory
  - listHealthScorecards
last_verified: 2026-12-29
---

# Explaining Health Scores, Coverage Thresholds, and Estimated Scores

## Target Roles
- CSM, CS Lead, Product Operations, Authorized Read-Only Member.

## Scoring Invariants
1. **Default Dimension Weights (Must Sum to 100%)**: Activity 40%, Key Adoption 25%, Support Burden 20%, Customer Feedback 15%.
2. **Freshness Expiry**: Metric observations older than the scorecard freshness window expire as missing data. Missing dimensions are never filled with 0 or 100.
3. **Coverage Gates**:
   - `coverage < 80%`: Classified strictly as `unknown` with no green/yellow/red band, and excluded from healthy green portfolio counts.
   - `80% <= coverage < 100%`: Computed as `Σ(weight × score) / effective_weight`, explicitly flagged `estimated: true` alongside missing/stale dimensions.
   - `coverage = 100%`: Full trusted score (`green >= 80`, `yellow 60..79.99`, `red < 60`).
4. **Immutable Historical Snapshots**: Publishing a new scorecard version or losing future telemetry never overwrites prior snapshots.

## Worked Example (Jinhe Commerce)
- Full 4 dimensions `80 / 60 / 100 / 80`: `32 + 15 + 20 + 12 = 79` (`yellow`, 100% coverage).
- Support dimension expires: effective weight `80%`, numerator `59`, estimated `59 / 0.8 = 73.75` (`yellow`, estimated, missing `support`).
- Activity also missing: effective weight `40% < 80%` → `unknown`; prior `79` snapshot remains intact.

## Recovery & Forbidden Actions
- Record fresh observations and re-run `previewCustomerHealth` to lift an account out of `unknown`.
- Forbidden: AI must never promise an `unknown` or missing-data customer is healthy, nor publish scorecards directly.
- Sanitized example: Share dimension scores and coverage percentages only without personal contact details.
