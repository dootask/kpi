---
id: commission-howto-workflow-en
locale: en
feature: commission-workflow
related_tools:
  - getMyEarnings
  - explainEarning
  - simulatePlan
  - listSettlementIssues
last_verified: "2026-12-29"
---

# How to Import Data, Simulate Plans, and Close Payroll Settlement

## 1. Import Orders, Receipts, and Refunds via CSV
1. Open the **Sales & Splits** tab and click **Import CSV**.
2. Choose **Sales Orders CSV** or **Receipts & Refunds CSV**, download the UTF-8 BOM sample template, and run **Dry-Run Preview** to inspect inserts, duplicate skips (`source_no`), and exception rows.
3. Rows missing an owner or required cost automatically enter the **Exceptions** queue until Ops updates and freezes their splits.

## 2. Clone a Plan Version & Simulate Historical Impact
1. Open **Plans & Sim** and click **Clone Version** on an active plan to create an editable draft.
2. Adjust tier thresholds, progressive/cliff mode, tax/cost deductions, or margin thresholds while reviewing the live SVG curve.
3. Select **Baseline Plan A** and **Candidate Plan B** in the Historical Plan Comparison Simulator and click **Run Simulation** to compare per-member impact before activating.

## 3. Confirm, Resolve Disputes, Lock & Export Payroll
1. Sales members expand per-entry formulas in **My Earnings**, confirm their statement (undisputed lines settle first even when another line is disputed), or raise a dispute with evidence.
2. Authorized reviewers rule on disputes in **Settlement** (self-approval of one's own financial adjustment is blocked). Supervisors approve, and independent Finance locks the statement permanently.
3. Click **Export Payroll CSV** to pick mapped columns and download a formula-injection-safe UTF-8 BOM file, then record the payout reference receipt.
