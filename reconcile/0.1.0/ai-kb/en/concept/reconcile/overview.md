---
id: reconcile.overview.concept.en
title: Bank Reconciliation Concepts — Roles, Balance Equation, and Lifecycle
type: concept
feature: reconcile
scope: end-user
locale: en
aliases:
  - what is bank reconciliation
  - reconciliation roles and permissions
  - bank line balance formula
related_tools: [getMe, getDashboard, listUnmatched]
related_pages: [application]
prerequisites: []
negative:
  - Does not initiate bank transfers or store banking credentials
  - Does not replace the general ledger
last_verified: "0.1.0"
---

# Bank Reconciliation Concepts

## 1. Roles
- **Cashier**: Imports bank, payment platform, and open-item CSV/XLSX statements and checks `Opening + Net Inflow = Closing`.
- **Sales**: Views and claims receipts assigned to them by supplying order references and notes.
- **Accountant**: Reconciles lines in the Match Desk, splits amounts, classifies fees/refunds/rounding variances, pairs internal transfers, and carries over cross-period items.
- **Finance Supervisor**: Reviews the Balance Reconciliation Statement, closes/locks periods, and performs audited reopens or next-period reversals.

## 2. Balance Invariant (Integer Minor Units)
Every bank line enforces:
`Original Amount = Signed Allocations + Confirmed Adjustments + Unallocated Balance` (`Unallocated >= 0`).

Example: Order total `1,000.00` (split into `600.00` and `400.00` receivables) settled via payment platform with `3.00` fee -> bank receives `997.00`:
- Allocations: `+600.00 + 400.00 = +1,000.00`
- Bank fee adjustment: `-3.00`
- Verification: `997.00 = 1,000.00 + (-3.00) + 0.00`

## 3. State Machine
`pending` → `suggested` / `claiming` → `partial` → `reconciled` → `locked`.
Undoing an allocation never mutates history; it inserts a negative reversal entry and restores balances on both sides.
