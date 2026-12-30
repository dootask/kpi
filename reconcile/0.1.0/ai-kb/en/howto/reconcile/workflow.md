---
id: reconcile.workflow.howto.en
title: Bank Reconciliation How-To — Import, Match, Claim, and Close
type: howto
feature: reconcile
scope: end-user
locale: en
aliases:
  - how to import bank csv or xlsx
  - how to reconcile bank fee differences
  - how to close accounting period
related_tools: [listUnmatched, suggestMatches, previewAllocation, getPeriodVariance]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# Bank Reconciliation Workflow

## 1. Import Statements
1. In the **Statements** tab, click **Import**, choose source type (Bank Statement / Payment Platform / Open Items) and target account.
2. Pick a mapping template (or use auto-detect), optionally enter opening and closing balances for verification, and upload a CSV (UTF-8 / BOM / GB18030 auto-detected) or XLSX file.
3. Click **Preview & Validate** to inspect `Opening + Net Inflow = Closing`, skipped duplicate transaction IDs, and any row errors before committing.

## 2. Match & Classify Variances
1. Open **Match Desk**, select an unmatched bank line on the left to view ranked match suggestions and score breakdowns.
2. Use **Batch Confirm Unique** to post strictly unique, zero-variance, same-currency matches. Ties and non-zero variances are automatically skipped.
3. For fee-deducted settlements (such as `997 = 600 + 400 - 3`), click **Apply Suggestion**, review the `-3.00` `bank_fee` adjustment, verify the live bottom bar shows `0.00` remaining, and confirm.

## 3. Claiming & Period Close
1. Assign unclaimed receipts to business owners in **Claims & Diffs** via the organization picker or escalate into a follow-up task.
2. In **Period Close**, verify the Balance Reconciliation Statement (opening diff = 0, variance = 0), then let a Finance Supervisor lock the period, export formula-safe CSV/XLSX, or print the A4 review sheet with masked account numbers.
