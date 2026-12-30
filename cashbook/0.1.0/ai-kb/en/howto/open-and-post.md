---
id: open-and-post-en
locale: en
feature: shifts-and-entries
related_tools:
  - previewCashShiftOpening
  - previewCashEntry
  - previewImport
last_verified: 2027-02-01
---

# Quick Start: Opening Shifts, Posting Cash Entries & CSV Import

## Role Prerequisites
- Cashiers and supervisors open shifts and post cash entries via the UI.
- AI assistants may only call read/validation endpoints (`previewCashShiftOpening`, `previewCashEntry`, `previewImport`) and must never execute live postings.

## Steps
1. **Preview Shift Opening**: Call `previewCashShiftOpening` with `location_id` to inspect the previous closed shift's handoff base and any unresolved differences or in-transit transfers. At most one active shift is permitted per location.
2. **Confirm Physical Opening Float**: Verify physical banknotes/coins before opening; the system binds `prev_shift_id` and rejects attempts to override prior-shift handoff amounts.
3. **Validate & Post Cash Entries**: Call `previewCashEntry` to validate currency, amount sign (`receipt`/`float_in` positive; `refund`/`cash_payout`/`safe_drop` negative), and `source_system + source_key` deduplication before submitting in the UI.
4. **POS CSV Import**: Call `previewImport` on UTF-8 CSV data. Duplicate source keys are flagged as skipped; electronic payment rows are rejected row-by-row.

## Example Input
```json
{
  "shift_id": "shift_sz01_a_am",
  "kind": "receipt",
  "amount_minor": 250000,
  "currency": "CNY",
  "payment_method": "cash",
  "source_system": "pos",
  "source_key": "POS-20270201-001",
  "reason": "Morning retail cash receipts"
}
```

## Recovery & Prohibited Actions
- On `ACTIVE_SHIFT_EXISTS` (409): Complete blind count and dual-signer close on the active shift first.
- On `NON_CASH_REJECTED` (422): Remove electronic payment rows and re-preview.
- Never alter source keys to bypass deduplication.
