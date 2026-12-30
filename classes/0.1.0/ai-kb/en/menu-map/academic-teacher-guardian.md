---
id: classes-menu-map-roles
locale: en
feature: navigation
related_tools:
  - getMe
  - listTeachingSessions
  - listTeachingClasses
  - getStudentHourLedger
  - getTeachingMetrics
last_verified: "2026-12-29"
---

# Role Entry Points & Five-Tab Workbench Map

## Role Prerequisites
Call `getMe` to determine the caller's active roles and accessible views.

## Available Views
| Tab | Capabilities | Academic / Admin | Instructor | Reviewer | Guardian |
|---|---|---|---|---|---|
| **Weekly Schedule** | Campus/week calendar, schedule preview & commit, publish, reschedule, substitute, cancel | Full read/write | Own sessions & start class | Read-only audit | Linked child sessions only |
| **Classes & Students** | Class capacity, student roster, enrollment, atomic transfer, resource blocks | Read/write (guardian contact gated) | Minimal roster for own classes | Read-only audit | Linked child profile only |
| **Attendance & Hours** | Record attendance, consumption preview, settle, pending retry, corrections | Full review & correction | Submit own session attendance | Confirm & approve corrections | Acknowledge own child attendance |
| **Leave & Makeup** | Leave requests, frozen-policy review, makeup linked to original attendance | Review leave & arrange makeup | View class leave status | Read-only audit | Submit leave for own child |
| **Hours & Reports** | Hour packages, adjustments/freezes, ledger reconciliation, separated metrics, CSV | Request adjustments, reports & exports | No other-student ledger access | Independent approval | Linked child ledger only |

## Failure Recovery
- If a tab or sensitive field appears masked or unavailable, ask a workspace administrator to verify role bindings or explicit guardian-viewer grants.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Directing users to non-existent payment, exam, or global search pages.
- **Counterexample**: An ungranted system administrator attempting to list raw guardian phone numbers (server redacts them automatically).
