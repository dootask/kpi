---
id: leave.howto.operations
title: How to Simulate Leave, Review Adjustments, Reconcile CSV, and Run Year-End Close
type: howto
feature: leave
scope: end-user
locale: en
aliases:
  - How to simulate leave duration
  - How to import opening balances or external approvals
  - How to run year-end close
related_tools: [simulateLeave, listExpiryBuckets, previewYearClose]
related_pages: [application]
last_verified: "0.1.0"
---

# Operational Guide

## 1. Simulate Leave Before Requesting
- Open **My Leave** and click **Simulate & Hold**.
- Select leave type and start/end date-time (e.g. `2026-06-05T14:00` to `2026-06-08T13:00`).
- Review exact minute totals, day-by-day exclusion reasons, and the FEFO bucket allocation plan.

## 2. Opening Balance CSV Import & Comp-Off Grants (HR/Admin)
- Open **Ledger → Balances & Expiry** and click **Import Opening CSV** or **Grant / Comp-Off**.
- CSV columns: `employee_no_or_userid,leave_type_code,minutes,effective_date,expiry_date,source_ref,notes`. Always preview before committing.

## 3. Dual-Review Adjustments
- HR initiates an adjustment under **Ledger → Adjustments** with a clear reason.
- A different authorized reviewer must approve or reject it. Self-review by the initiator is strictly rejected (HTTP 403).

## 4. External Approved Leave CSV Reconciliation
- Upload approved leave CSV (`external_id,external_version,user_key,leave_type_code,start_at,end_at,minutes,event_type`) under **Ledger → External Sync**.
- Duplicate events are skipped idempotently; insufficient balance, resigned employees, or unmatched IDs enter the exception queue without silent overdraft.

## 5. Year-End Close Dry-Run & Commit
- Under **Policy & Close → Year-End Close**, run **Dry-Run Preview** to verify carryover and expiration totals before clicking **Commit & Lock Period**.
