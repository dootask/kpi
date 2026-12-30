---
id: classes-faq-makeup-transfer-recovery
locale: en
feature: makeup-transfer
related_tools:
  - getStudentHourLedger
  - listTeachingSessions
  - getTeachingMetrics
last_verified: "2026-12-29"
---

# FAQ: Makeup Anti-Double-Charge, Cancellations, Transfers & Recovery

## Role Prerequisites
Academic directors, reviewers, instructors, and authorized guardians.

## Questions & Answers
### 1. Does scheduling a makeup after an unexcused absence charge twice?
No. Every makeup links to `original_attendance_id`. If the original absence already deducted 45 minutes, the makeup automatically resolves to `free_makeup`, keeping net consumption at 45 minutes total.

### 2. How are institution cancellations handled for already-settled sessions?
Academic staff cancel the session with a reason; the server reverses every original package allocation exactly without creating synthetic attendance rows.

### 3. How do freezes and expirations interact?
Freezing is a zero-sum sub-account transfer (`available -> frozen`). Expiration sweeps move remaining unconsumed available and frozen minutes into the `expired` sub-account without re-deducting past consumption or granting indefinite extension.

### 4. How do class transfers work across different course durations?
Enrollment transfer moves the student atomically while checking target class capacity. Converting 45-min packages to 60-min courses requires an independently approved conversion adjustment.

### 5. How is consistency verified after concurrency or restart?
SQLite WAL transactions guarantee single-winner room booking and idempotent settlement retries. Use `getStudentHourLedger` and `getTeachingMetrics` after restart to confirm sub-account invariants.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Allowing AI to submit attendance, mutate hour balances, or export minor contact lists.
- **Counterexample**: Including guardian phone numbers or home addresses on printable sign-in sheets (keep printed rosters minimal).
