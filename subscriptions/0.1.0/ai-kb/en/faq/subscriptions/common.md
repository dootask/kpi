---
id: subscriptions-faq.faq.en
title: Subscriptions Frequently Asked Questions
type: faq
feature: subscriptions
scope: end-user
locale: en
aliases:
  - How are monthly fixed costs and multi-department allocations calculated
  - How is idle seat waste calculated
  - How are renewal price hikes tracked
  - Will renewal reminders spam repeatedly
related_tools: []
related_pages: [application]
last_verified: "0.1.0"
---

# Frequently Asked Questions

## How are Monthly Fixed Costs and Multi-Department Cost Allocations calculated?
Only active and expiring subscriptions are included (paused and archived items are excluded). Each cycle cost is converted to CNY and normalized to monthly and annual equivalents. When a subscription defines multi-department allocations totaling 100%, both the department cost breakdown and department annual budget execution use the post-allocation attributed amounts.

## How is idle seat waste estimated?
If a seat unit price is provided, the system normalizes that unit price to monthly CNY; otherwise it divides the subscription's monthly CNY cost by total seats. Monthly reclaimable waste equals `idle seats × monthly unit seat cost`, and annual savings equal `monthly waste × 12`.

## How is renewal price change percentage calculated?
The system automatically records price points on creation, price edits, and recorded renewals. Percentage change compares the latest cycle CNY cost against the immediately preceding price point and highlights hikes in the ledger, detail drawer, and dashboard.

## Will renewal alerts spam repeatedly?
No. Each alert is deduplicated by `(subscription_id, next_billing_date, tier)` in the alert log table, so every tier (30d / 7d / 1d / overdue) is delivered at most once per billing cycle.
