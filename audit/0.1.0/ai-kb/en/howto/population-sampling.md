---
id: audit-howto-population-sampling-en
locale: en
feature: population-sampling
related_tools:
  - previewImport
  - previewAuditSample
last_verified: 2026-12-29
---

# Population Import and Deterministic Sampling Guide

## Role Prerequisites
- Lead auditors and auditors may validate CSV uploads (`previewImport`) and preview deterministic samples (`previewAuditSample`).
- Committing formal populations and freezing sample sets require human confirmation in the UI.

## Steps
1. Prepare a UTF-8 CSV file with columns `source_key,amount,currency,stratum,vendor,summary`.
2. Call `previewImport` to validate every row and catch duplicate `source_key` or malformed amounts before committing.
3. Totals are aggregated strictly per currency (never summing across currencies). Appending rows creates population `v2` without altering sample sets frozen against `v1`.
4. Call `previewAuditSample` with `method` (`stratified`, `random`, or `judgmental`), fixed `seed` (e.g., `202701`), and `sampleSize`.

## Input Example & Expected Output
- **Input**: `populationId = "pop-ns1-v1"`, `method = "stratified"`, `seed = 202701`, `sampleSize = 10`.
- **Expected**: Consecutive calls with `SPLITMIX64-v1` return the exact same 10 unique `sourceKey` values including `CG-0088`.

## Failure Recovery
- If `DUPLICATE_SOURCE_KEY` errors appear, deduplicate the CSV and re-run preview. Failed batches never leave partial formal population records.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Treating a clean 10-item sample as absolute proof of zero population error; submitting judgmental selections without justification; allowing AI to freeze formal sample sets.
- **Counterexample**: Spreadsheet formulas like `=CMD|...` in imported CSV cells are escaped on export and never executed.
