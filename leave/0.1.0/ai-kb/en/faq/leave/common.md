---
id: leave.faq.common
title: Frequently Asked Questions (Conversions, Cross-Year, Refunds, External Sync)
type: faq
feature: leave
scope: end-user
locale: en
aliases:
  - How is Friday afternoon to Monday morning calculated
  - Does refunding an expired bucket extend its expiry
  - Why was an approved leave not deducted
related_tools: [getMyBalance, simulateLeave, listExpiryBuckets, previewYearClose]
related_pages: [application]
last_verified: "0.1.0"
---

# Frequently Asked Questions

### Q1: How many minutes are deducted for Friday 14:00 to Monday 13:00?
Under the standard shift (`09:00–13:00` and `14:00–18:00`, Mon–Fri), Friday PM counts 240 min, Saturday and Sunday count 0 min (`weekend_rest`), and Monday AM counts 240 min—deducting **exactly 480 minutes (8 hours / 1 day)**. Statutory holidays or compensatory workdays automatically adjust the day-by-day breakdown.

### Q2: If a leave is cancelled/refunded after the original bucket expired, does it come back as available?
**No.** Refunds trace back to the original allocated buckets. Minutes from still-valid buckets return to available balance, whereas minutes from already-expired buckets immediately record as `refund_expired` and **never extend expiry**. Any discretionary compensation must be issued via a separate grant or dual-review adjustment.

### Q3: Does changing a policy version alter last year's closed balances?
**No.** Committed year-end close runs lock the period. Activating a new policy version only affects open/future periods and never recalculates closed periods.

### Q4: Can the AI assistant approve adjustments or commit year-end close?
No. AI tools are strictly read-only and simulation-only (`getMyBalance`, `simulateLeave`, `listExpiryBuckets`, `previewYearClose`). All balance mutations require confirmation in the application UI by an authorized user.
