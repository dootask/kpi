---
id: commission-menu-map-en
locale: en
feature: commission-navigation
related_tools:
  - getMe
  - getDashboard
  - getMyEarnings
  - listSettlementIssues
  - getAnalytics
last_verified: "2026-12-29"
---

# Sales Commission Navigation Map

| Tab | Purpose | Roles | Related Tools |
|---|---|---|---|
| My Earnings | View personal net payable, estimated, and clawback KPIs, expand per-entry formulas, confirm statements, raise disputes, and print A4 personal statements | All sales & members | `getMyEarnings`, `explainEarning` |
| Sales & Splits | Search orders, resolve the Exception Queue, enter deals, import UTF-8 BOM CSVs, edit multi-owner basis-point splits, and log receipts/refunds | Ops, Payroll, Supervisors, Admins (Sales sees own deals) | Order/Split/Receipt management |
| Plans & Sim | Manage plan versions, view SVG tiered curves, clone drafts, and simulate Plan A vs Plan B against historical periods | Payroll, Admins (read-only rules for all) | `listPlans`, `simulatePlan` |
| Settlement | Track statement lifecycle (Pending → Confirmed → Approved → Locked → Exported → Paid), rule on disputes, escalate to tasks, and export mapped payroll CSV | Supervisors, Payroll, Finance, Admins (Sales sees own) | `listSettlementIssues` |
| Analytics | View effective commission rates by category & department, pending negative carry-forward balances, and audit trail | Role-scoped | `getAnalytics` |
