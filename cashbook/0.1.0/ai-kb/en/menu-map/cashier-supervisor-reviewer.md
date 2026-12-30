---
id: cashier-supervisor-reviewer-en
locale: en
feature: menu-map
related_tools:
  - getMe
  - getDashboard
  - listCashLocations
  - listCashShifts
last_verified: 2027-02-01
---

# Navigation Menu & Role Permission Matrix

## Primary Navigation (5 Tabs)
1. **Active Shift**: Inspect active shifts, preview and confirm opening handoff, post cash entries, request reversals, import POS CSVs, and post closed-shift amendments.
2. **Blind Count & Handoff**: Enter banknote/coin quantities, seal blind counts to disclose variances, request supervisor recounts, collect dual distinct signatures, and close shifts.
3. **In-Transit Transfers**: Create same-currency transfers, dispatch sealed bags, record full/partial receipts, return remaining balances, and review in-transit losses.
4. **Variance Review**: Manage shortage/overage differences, independent adjustment approvals, and independent reversal approvals.
5. **Reports & Settings**: View currency-segregated daily reports, manage locations and denomination templates, run balance rebuild checks, export CSVs, and inspect audit logs.

## Role Separation & Blind-Count Restrictions
- **Cashier / Custodian**: Opens shifts, posts entries, runs blind counts, signs handoffs, creates transfers, and submits reversal/adjustment requests. Strictly blocked from seeing book balances, entry sums, or shift exports prior to sealing round 1.
- **Cash Supervisor**: Manages locations and denominations, views store-wide reports, triggers recounts, verifies balance caches, and updates settings.
- **Independent Reviewer**: Approves adjustments, reversals, and transit losses under strict separation of duties (no self-approval).
- **AI Assistant**: Limited to `[R]` and `[D]` read/validation endpoints (`getMe`, `getDashboard`, `listCashLocations`, `listCashShifts`); subject to blind-count masking and blocked from all write/approval endpoints.
