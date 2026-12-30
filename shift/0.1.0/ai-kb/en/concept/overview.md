---
id: shift-concept-overview-en
locale: en
feature: shift-core
related_tools:
  - getMe
  - getDashboard
  - listEmployees
  - listQualifications
  - listRosters
  - getRosterDetail
  - generateRosterPreview
  - getCoverage
  - getReports
last_verified: "2026-12-29"
---

# Staff Shift Core Concepts, Invariants & Permission Boundaries

Staff Shift manages frontline schedules across retail stores, contact centers, warehouses, and clinics. It does not replace leave balance tracking, on-call rotations, or payroll calculation.

## 1. Roster Lifecycle & Immutable Snapshots
- State machine: `draft → review → published → active → closed`.
- Published rosters are immutable snapshots. Any revision must create a new draft version (`v+1`), preserving prior versions for audit and historical lookup.
- Coverage equation: `assigned + approved_temp vs required`. Rosters with open gaps cannot be published unless an administrator explicitly confirms the gaps with a reason.

## 2. Scheduling Invariants
- **No Overlaps**: A staff member cannot hold overlapping `[start, end)` shifts, including across midnight boundaries.
- **Qualification Expiry**: Staff must hold an active, non-expired qualification for the assigned position on the shift start date.
- **Unavailability Protection**: Recurring weekday or date-specific unavailability blocks assignments and is skipped during auto-fill preview.
- **Rest & Consecutive Hours**: Adjacent shifts must satisfy store minimum rest hours (default 11h) and max consecutive hours (default 10h).

## 3. Permission Isolation & AI Boundaries
- Regular employees only see and operate on their own shifts, swap requests, and attendance confirmations. Resigned accounts lose future access while historical records remain intact.
- AI assistants are restricted to read-only inspection and dry-run fair-rotation suggestions (`generateRosterPreview`). AI must never publish rosters, write assignments directly, or accept/approve shift swaps on behalf of users.
