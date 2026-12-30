---
id: leave.concept.overview
title: Leave Balance Overview & Accounting Model
type: concept
feature: leave
scope: end-user
locale: en
aliases:
  - What does Leave Balance do
  - How are leave buckets and FEFO calculated
related_tools: [getMe, getDashboard, getMyBalance, simulateLeave, listExpiryBuckets]
related_pages: [application]
last_verified: "0.1.0"
---

# Leave Balance Overview

Leave Balance replaces manual HR spreadsheets with an auditable, minute-accurate leave ledger:

1. **Minute-Level Shift & Work Calendar Engine**: Stores all entitlements and deductions in integer minutes. Automatically excludes rest days, statutory holidays, midday breaks, and already-occupied leave slots while honoring compensatory workdays and overnight shifts—providing day-by-day explanations.
2. **FEFO Expiry Buckets**: Every opening balance, accrual, comp-off grant, carryover, or adjustment is tracked as a bucket with its own effective and expiry dates. Deductions always consume earliest-expiring buckets first (FEFO).
3. **Versioned Policies & Priority**: Supports tenure tiers, hire/resign proration, calendar-year or anniversary cycles, carryover caps, comp-off multipliers, and negative balance limits. Exception priority is strictly `user > department > global`, and policy changes never retroactively recalculate closed periods.
4. **Dual-Review Adjustments & External Reconciliation**: Manual adjustments require an independent reviewer (initiator self-review is blocked). External approved leave CSV imports deduplicate idempotently by `(source_system, external_id, external_version)` and route anomalies to an exception queue.
5. **Role-Based Access**: Employees see their own balances, statements, and team availability; Managers see team busy/free calendar (no private leave reasons) and department reports; HR manages policies, calendars, imports, and year-end close; Reviewers approve adjustments.
