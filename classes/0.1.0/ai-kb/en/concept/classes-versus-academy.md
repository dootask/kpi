---
id: classes-concept-versus-academy
locale: en
feature: boundaries
related_tools:
  - getTeachingSession
  - listTeachingClasses
  - getTeachingMetrics
last_verified: "2026-12-29"
---

# Boundaries: Class Scheduling vs Corporate LMS and Hour Ledgers

## Role Prerequisites
Applies to academic directors, schedulers, instructors, front-desk staff, and authorized guardians.

## Core Distinctions
1. **Class Scheduling vs Corporate Training LMS**: This plugin manages group classes and 1-on-1 studio sessions, room/teacher/student conflicts, and minute-precision hour consumption. It does not build exam banks, quiz grading, or employee compliance training.
2. **Student Attendance vs Staff Timeclock**: Attendance tracks student presence and actual instructional minutes per session, separate from HR check-ins.
3. **Minute-Precision Hours vs Financial Payments**: The ledger stores exact integer minutes (e.g. 45 min = 1 display lesson hour for a piano course) and never silently swaps 45-min and 60-min courses 1:1. Hour package source references represent academic approval, not payment receipts or invoices.

## Example & Expected Outcome
- Calling `getTeachingSession` returns a role-minimized roster and the frozen consumption policy.
- Expected: instructors see only their own sessions and minimal student names; guardians see only their explicitly linked child.

## Failure Recovery
- Unauthorized session IDs return a neutral `404` to prevent object enumeration. Verify role bindings and campus scope.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Treating granted hours as payment proof or exchanging 45-min and 60-min course packages without approved conversion rules.
- **Counterexample**: Posting a full roster of minors or guardian phone numbers into a group chat (always inspect via authenticated scoped detail views).
