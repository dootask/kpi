---
id: risk-concept-assessment-en
locale: en
feature: risk-control-assessment
related_tools:
  - getRisk
last_verified: 2026-12-29
---

# Risk, Control, and Inherent vs. Residual Assessment Boundaries

## Role Prerequisites
- Intended for risk administrators, business risk owners, control executors, independent reviewers, and management committees.
- Users may call `getRisk` only within their authorized business domain.

## Core Distinctions
1. **Risk**: An uncertain event around a business objective with explicit cause and consequence (for example, `FX-001 Single-Source Core Packaging Supplier`).
2. **Control**: A recurring preventive or detective measure operated to reduce likelihood or impact (for example, qualified backup supplier review and trial run).
3. **Inherent vs. Residual Scoring**:
   - **Inherent score**: Raw exposure assuming no control or ineffective control (`L4 × I5 = 20 / Critical`).
   - **Residual score**: Current exposure backed by **independently tested and passed control evidence** (`L2 × I4 = 8 / Medium`). Residual reduction without control evidence is blocked from submission.
4. **Module Boundaries**: Internal audit performs periodic independent sampling conclusions; generic tasks track one-off work. Risk Control maintains continuous risk registers, control catalogs, and KRI thresholds without acting as a credit, fraud, or legal-ruling engine.

## Example Input & Expected Output
- **Input**: Call `getRisk` for `rsk-fx-001` (Chengchuan Foods · Supply Chain domain).
- **Expected**: Returns risk statement, approved inherent 20 / residual 8 assessment, linked shared backup control, and active KRI summary.

## Failure Recovery
- A `404` response means the record does not exist or falls outside your domain permissions. Contact a risk administrator to review domain role bindings.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Treating one-off tasks or audit findings as continuous controls, or lowering residual scores without tested control evidence.
- **Counterexample**: A Finance-domain user querying Supply Chain `FX-001` receives a neutral `404`, and neither list totals nor heatmaps disclose Supply Chain counts.
