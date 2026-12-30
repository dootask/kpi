---
id: reconcile.rules.faq.en
title: Bank Reconciliation FAQ — Debit/Credit, Fees, Duplicates, and Reopen
type: faq
feature: reconcile
scope: end-user
locale: en
aliases:
  - debit vs credit direction
  - are bank fees treated as sales refunds
  - duplicate file import and missing tx id
  - why is period close blocked
related_tools: [suggestMatches, previewAllocation, getPeriodVariance]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# Frequently Asked Questions

## 1. How are debit and credit mapped?
From the bank statement perspective, **Credit / Inflow** increases the cash account (`in`) and **Debit / Outflow** decreases it (`out`). Dual debit/credit columns and signed amount columns are both supported; rows with both debit and credit non-zero are rejected.

## 2. Are payment handling fees treated as sales refunds?
No. Channel fees (e.g., `3.00`) are classified under `bank_fee` adjustment (`-3.00`) so the full order receivable (`1,000.00`) settles cleanly. Actual product return refunds (e.g., `100.00`) are matched against dedicated `refund` open items.

## 3. How are duplicate files vs genuine same-day transactions handled?
- **Identical file hash**: Blocked immediately on re-import (0 rows inserted).
- **Duplicate `bank_tx_no`**: Strictly skipped per account via unique index.
- **Missing `bank_tx_no` with same date/amount/counterparty**: Kept as separate lines so real twin transactions are not lost, and flagged as `suspected_duplicate` for manual verification.

## 4. Why does period close fail on a 1-cent mismatch?
Period close requires `opening_diff = 0`, `statement_diff = 0`, and `variance = 0`. Even a 1-cent (`0.01`) opening balance discrepancy blocks close with HTTP 422. Closed periods require a Finance Supervisor and mandatory reason to reopen or record a next-period reversal.
