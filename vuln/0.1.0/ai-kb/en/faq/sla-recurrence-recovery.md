---
id: vuln-faq-sla-recurrence-recovery
locale: en
feature: metrics-and-sla
related_tools:
  - getVulnMetrics
  - getDashboard
last_verified: "2026-12-29"
---

# SLA Downgrade, Extensions, Recurrence Cycles, and Metrics Caliber FAQ

## Role Prerequisites
- Any authenticated user can call `getVulnMetrics` and `getDashboard` strictly within their authorized system scope.

## Frequently Asked Questions
1. **Why does an overdue vulnerability remain overdue after downgrading its priority?**
   First triage freezes `original_sla_due`. Lowering priority requires a documented reason and never pushes back the due date or clears `is_overdue`.
2. **Do approved SLA extensions improve the original SLA on-time rate?**
   No. Extensions update the effective deadline and record an entry in `sla_extensions`, while `on_time_rate_pct` always evaluates against the immutable `original_sla_due` baseline.
3. **Are risk acceptances or false positives included in MTTR?**
   No. `mttr_hours` only averages verified `resolved` cycles; `accepted_risk` and `false_positive` are reported separately and excluded from both numerator and denominator.
4. **What happens when risk acceptance expires or a resolved vulnerability recurs?**
   - Expired risk acceptances automatically transition to `expired` and return the instance to `triaged`.
   - Recurrence transitions `resolved -> reopened`, increments `cycle_no` (e.g., 1 to 2), and preserves `first_seen` plus prior cycle durations.

## Recovery
- Background sweeps and read-path checks automatically reconcile expired exceptions after restarts; never edit the SQLite database manually.

## Prohibited Actions
- Never split an instance to reset vulnerability age silently; never query counts for unauthorized systems.
