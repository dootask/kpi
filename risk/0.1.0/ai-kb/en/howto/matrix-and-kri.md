---
id: risk-howto-matrix-and-kri-en
locale: en
feature: matrix-and-kri
related_tools:
  - previewRiskAssessment
  - listRiskMatrices
last_verified: 2026-12-29
---

# 5×5 Matrix Versioning and KRI Hysteresis Alerting

## Role Prerequisites
- Business risk owners can run `previewRiskAssessment`; authorized domain members can inspect versions via `listRiskMatrices`.

## Steps
1. Review the active matrix: default `score = L × I` (`1–4` Low, `5–9` Medium, `10–16` High, `17–25` Critical), with multi-dimensional financial/compliance/operational impact aggregated via **max** so severe impacts are never diluted.
2. Call `previewRiskAssessment` with `L=4, I=5` (`20 / Critical`) and residual `L=2, I=4` (`8 / Medium`) to verify score bands and control-evidence requirements.
3. Publishing a new matrix version freezes its effective date without recalculating historical approved assessments; cross-version heatmaps display a **Methodology Changed** indicator.
4. Configure KRI hysteresis (e.g., Single-Source Procurement Ratio `> 60%` for `2` consecutive periods to alert, `< 55%` to recover): observations `62%`, `64%`, `missing`, `54%` open one alert in month 2, hold alert state on month 3 missing data, and close in month 4.

## Failure Recovery
- If preview flags missing control effectiveness evidence, complete control evidence submission and independent passing test before submitting the assessment.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: AI must not declare controls effective or approve assessments; missing KRI data must never be treated as `0`.
- **Counterexample**: An assessor attempting to approve their own assessment is rejected with `403 SELF_REVIEW_FORBIDDEN`.
