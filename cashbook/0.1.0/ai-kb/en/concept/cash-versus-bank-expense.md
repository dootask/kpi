---
id: cash-versus-bank-expense-en
locale: en
feature: concept
related_tools:
  - listCashLocations
last_verified: 2027-02-01
---

# Physical Cash vs. Bank Flows and Expense Approvals

## Target Roles
Store cashiers, petty cash custodians, cash supervisors, and independent reviewers.

## Core Boundaries
This app records only **physical cash** (banknotes and coins) across tills, store safes, and treasury vaults. It strictly separates from:
- **Bank reconciliation & electronic payments**: WeChat Pay, Alipay, card payments, stored-value cards, and bank transfers are rejected on post and CSV import (422 `NON_CASH_REJECTED`).
- **Expense reimbursement & procurement**: This app does not approve expenses, initiate payments, or settle AR/AP; it records physical cash disbursement evidence and source references only.
- **General ledger**: All amounts use exact signed minor-unit integers without floating-point rounding. Foreign currencies are counted independently with zero cross-currency netting.

## Steps & Example
Call `listCashLocations` to inspect authorized tills, safes, and treasury vaults along with their assigned currencies.

## Recovery & Prohibited Actions
- Never re-label electronic payments as physical cash.
- Never convert foreign currency into local currency to net balances.
- Never delete posted entries; submit a reversal request for independent approval instead.
