---
id: classes-howto-attendance-consumption
locale: en
feature: attendance-ledger
related_tools:
  - previewTeachingConsumption
  - getStudentHourLedger
  - getTeachingSession
last_verified: "2026-12-29"
---

# Attendance, Minute-Precision Consumption, Pending Settlement & Reversals

## Role Prerequisites
- Consumption preview (`previewTeachingConsumption`) and scoped ledger reads (`getStudentHourLedger`): authorized academic staff, assigned instructor, or linked guardian.
- Recording attendance, confirming settlement, retrying pending settlements, and approving corrections: human-reviewed UI actions only.

## Steps
1. After starting a published session, the instructor submits attendance facts (`present`, `late`, `early_leave`, `excused_leave`, `unexcused_absent`) and actual minutes.
2. Call `previewTeachingConsumption` to inspect expected minute deductions and earliest-expiry-first package allocations.
   Example (45-min course):
   - Lin Xiaohe (450 min balance) present -> deducts 45 min, leaving 405 min (9 display lessons).
   - Chen Zimo (90 min balance) approved early leave -> deducts 0 min, leaving 90 min.
   - Xu Anning (30 min balance) present -> never goes negative (-15); attendance fact is preserved as `settlement_pending` with balance still 30 min.
3. Once an independent reviewer approves a 45-min top-up for Xu Anning, retry settlement idempotently: deducts 45 min once (balance 30 min); double-clicks never double-charge.
4. Correcting settled attendance (e.g. present -> approved leave) requires independent approval: reverses the exact original package allocation first, then applies the new deduction.

## Expected Outcome
- Available minutes are always >= 0 and ledger totals reconcile exactly with available, frozen, expired, and restricted sub-accounts.

## Failure Recovery
- If the original package has already expired at correction time, reversed minutes move into `restricted_minutes` for explicit academic extension review rather than silently renewing the package.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Letting AI mark attendance, acknowledge on behalf of a guardian, or allowing an instructor to self-approve hour grants.
- **Counterexample**: Omitting attendance for low-balance students (always record real attendance and route shortfalls to `settlement_pending`).
