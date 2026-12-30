---
id: blind-count-handoff-en
locale: en
feature: blind-count
related_tools:
  - getCashShift
last_verified: 2027-02-01
---

# Blind Denomination Counting, Sealing, Recounts & Dual-Signer Handoff

## Role Prerequisites
- Cashiers enter denomination counts and seal counts; incoming cashiers sign receipt; supervisors may request recounts.
- Before the first count round is sealed, book balances are strictly masked (`blind_hidden: true`) for cashiers and AI callers. Calling `getCashShift` omits `book_balance_minor` and `expected_minor`, and entry listing is blocked to prevent back-calculation.

## Steps
1. **Start Count & Freeze Cutoff**: Start a closing count or spot check with a bag seal number; the system freezes `cutoff_seq`.
2. **Enter Denomination Quantities**: Record exact banknote/coin quantities (e.g., 100×10 + 50×5 + 20×2 + 10×1 = 1,300.00) and save draft.
3. **Seal & Disclose Variance**: Sealing locks the denomination snapshot and discloses expected balance and `difference = actual - expected`. Non-zero variance automatically opens a difference record.
4. **Supervisor Recount (Optional)**: Supervisors may return a submitted count for recount; the original round stays immutable and `round_no + 1` opens as a fresh draft.
5. **Dual Distinct-Person Signatures**: Outgoing (`handover`) and incoming (`receiver`) cashiers must be two distinct users before closing the shift.

## Recovery & Prohibited Actions
- AI must never attempt to infer or reveal masked book balances before sealing.
- Sealed denomination lines cannot be edited to hide shortages (422 `COUNT_ALREADY_SEALED`).
- Self-signing both handover and receiver is rejected (422 `SAME_SIGNER_FORBIDDEN`).
