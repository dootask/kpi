---
id: analytics.troubleshooting.faq.en
title: FAQ: Retention Unavailable, Historical Isolation, Late Events, and Suppression
type: faq
feature: analytics
scope: end-user
locale: en
aliases:
  - why is cohort retention unavailable
  - why imported historical csv does not appear in funnels
  - how are late events handled
  - why does csv export show suppressed under 10
related_tools: [getCohort, getIngestHealth, getSiteSummary]
related_pages: [application]
prerequisites:
  - Access to the target analytics site
negative:
  - Small-sample suppression cannot be disabled on public frozen shares or public exports
  - Events arriving more than 48 hours late do not rewrite frozen sessions
last_verified: v0.1.0
---

# Frequently Asked Questions

## Why is Cross-Day Cohort Retention marked unavailable?

Cohort retention requires persistent consented anonymous IDs across days. When a site uses `anonymous_pv` mode or has no consented visitors in the period, the workspace refuses to trade privacy for cross-day tracking and displays the consent coverage notice instead.

## What do the four cohort cell states mean?

- **Empty**: Zero new first-visit consented visitors arrived on that cohort day.
- **Pending**: The target observation date is in the future; these cells are excluded from Day-1 / Day-7 average denominators.
- **`< 10` (Suppressed)**: Protected by k-anonymity because the cohort or cell has fewer than 10 visitors.
- **`0.0%`**: The observation window elapsed for a valid cohort, and zero visitors returned on that day.

## Why do imported historical daily CSV rows not affect funnels or cohorts?

Historical CSV files contain daily aggregates without event sequence or session timestamps. They are stored strictly under `historical_import` isolation for trend reference only and never infer funnels or retention.

## How do late events and Right to Erasure work?

- Events arriving within **48 hours** trigger recomputation of affected sessions and daily rollups; events beyond 48 hours are isolated.
- Administrators can erase any anonymous visitor ID in **Sites -> Configure Site**, immediately deleting raw events and sessions and re-aggregating daily totals.
