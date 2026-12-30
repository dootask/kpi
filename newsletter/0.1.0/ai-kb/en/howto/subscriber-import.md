---
id: newsletter-howto-subscriber-import
locale: en
feature: subscriber-import
related_tools:
  - previewSubscriberImport
last_verified: "2026-12-29"
---

# Importing Historical Subscriber Lists with Quarantine & Suppression Guards

## Role Prerequisites
- Preview (`previewSubscriberImport`): List administrators, marketing editors, or AI assistants may run row-by-row validation for consent proof, suppressions, and malformed rows.
- Commit import: Restricted to authorized human administrators confirming source proof in the UI (never delegated to AI).

## Steps
1. Prepare a UTF-8 CSV (BOM supported) with columns: `email,display_name,locale,lists,source,proof_ref`.
2. Call `previewSubscriberImport` with the CSV payload and policy version.
3. Inspect the four preview counters: `valid_rows`, `quarantine_rows`, `skipped_rows` (suppressed/unsubscribed), and `error_rows`.
4. After verifying source proof in the UI, an administrator confirms and commits the batch.

## Sample Input
```csv
email,display_name,locale,lists,source,proof_ref
lin.xin+design@QINGSHAN.INVALID,Lin Xin,zh-CN,qingshan-weekly,design_salon_2027,checkin-20270301
liuan@qingshan.invalid,Liu An,zh-CN,brand-focus,offline_excel,manual-proof
noproof@qingshan.invalid,No Proof User,zh-CN,qingshan-weekly,legacy_sheet,
```

## Expected Result
- `lin.xin+design@QINGSHAN.INVALID` normalizes to `lin.xin+design@qingshan.invalid` (dots and `+design` intact) and is marked valid.
- `liuan@qingshan.invalid` is marked `skip_unsubscribed` and is NOT revived even when targeted at a different list (`brand-focus`).
- `noproof@qingshan.invalid` lacks `proof_ref` and enters `quarantine`, blocking it from campaign snapshots.

## Failure Recovery
- Batches exceeding 10,000 rows or 10 MB return HTTP 413; split into smaller files and retry.
- Malformed rows do not corrupt valid rows; fix reported row numbers and re-preview.

## Prohibited Actions & Redacted Counter-Example
- **Never** fabricate `proof_ref` values to bypass quarantine or attempt to revive unsubscribed addresses via list reassignment.
- **Counter-example**: Never paste real customer spreadsheets into chat prompts; use `.invalid` demo addresses.
