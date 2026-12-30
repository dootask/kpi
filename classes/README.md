# Class Scheduling (`classes`)

A single-binary MoonBit 1.0 Native + SQLite WAL + React 19 workbench for academic directors, schedulers, instructors, front-desk coordinators, and authorized guardians to manage classes, schedules, attendance, leave/makeup, and minute-precision hour ledgers.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Class Scheduling (`classes`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Scope & Boundaries

- Focused on regular group classes and 1-on-1 studio lessons: campuses, classrooms, teacher qualifications, student enrollments/transfers, conflict-free scheduling, attendance verification, leave/makeup anti-double-charge, and minute-precision hour balances.
- Does **not** duplicate corporate LMS exams, payment gateways, invoicing, payroll, or workspace global search (`search:` protocol is intentionally omitted).
- Guardian contacts and minor student rosters follow strict least-privilege isolation; system administrators do not automatically inherit guardian contact read access.

## Key Capabilities

1. **Weekly Schedule & Conflict Engine**: Half-open `[start, end)` overlap checks for teacher, room, and student; cross-campus travel buffer enforcement; DST non-existent/ambiguous local timestamp rejection; transactional concurrency protection.
2. **Classes, Students & Privacy**: Class capacity & room capacity validation, enrollment and atomic transfer, teacher substitution with historical snapshots, and guardian-scoped views.
3. **Attendance & Minute-Precision Consumption**: Frozen session policies (e.g. 45 min = 1 display lesson hour), non-negative balance guarantee, `settlement_pending` exception queue with idempotent retry, exact original-package reversal on correction (expired packages route to restricted balance without silent renewal).
4. **Leave, Makeup & Cancellation**: Approved early leave at 0 charge, makeup linked to original attendance to prevent double charging, and exact reversal on institution cancellation.
5. **Hour Packages, Adjustments & Reports**: Available / frozen / expired sub-account ledger, dual-person approval for grants/adjustments/freezes/conversions, CSV import preview & commit, and formula-safe CSV exports.

## Development

```bash
# Backend unit tests (CL-01 ~ CL-07 + RBAC & idempotency)
export PATH="$HOME/.moon/bin:$PATH"
cd src/backend && moon test

# Frontend typecheck & build
cd src/frontend && pnpm install && pnpm typecheck && pnpm build
```
