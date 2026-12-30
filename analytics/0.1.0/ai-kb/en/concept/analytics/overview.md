---
id: analytics.overview.concept.en
title: Product Analytics Concepts: Visitors, Sessions, and Privacy Boundaries
type: concept
feature: analytics
scope: end-user
locale: en
aliases:
  - what is the difference between visitors and sessions
  - how does 30 minute session splitting work
  - what is small sample k-anonymity suppression
  - product analytics methodology
related_tools: [getDashboard, getSiteSummary, runSavedFunnel]
related_pages: [application]
prerequisites:
  - Logged into the workspace with access to at least one analytics site
negative:
  - Never stores raw IP addresses, raw query strings, or form values
  - Never tracks visitors across sites, records screens, or builds user profiles
  - Historical CSV rollups never participate in funnel or cohort retention calculations
last_verified: v0.1.0
---

# Product Analytics Core Concepts

Product Analytics provides privacy-first website and product conversion analysis without collecting personally identifiable information.

## Visitors, Sessions, and 30-Minute Idle Splitting

- **Unique Visitors**: Counted only after explicit user consent (`consent=true`) using a per-site salted anonymous hash (`v_...`). Visitors cannot be correlated across different sites.
- **Sessions**: Consecutive consented events from the same anonymous visitor belong to one session. Whenever the gap between two adjacent events exceeds **30 minutes**, a new session is started automatically.
- **Consent Gate Modes**: Under `consent_required` (default), events without consent are dropped before storage. Under `anonymous_pv`, only aggregate pageview counts are incremented with no persistent visitor ID or session created.

## Ordered Non-Consecutive Funnels & k-Anonymity (< 10)

- **Ordered Funnels**: Evaluated strictly inside a single session in chronological order, counting each session at most once per step with Step-1 sessions as denominator. `A -> A -> B -> C` counts once; out-of-order `B -> A -> C` does not complete; `A` and `B -> C` split across a >30-minute session gap never chain.
- **Small-Sample Suppression**: Any dimension row or cell with fewer than 10 sessions is masked as `< 10 (Suppressed)` in frozen share snapshots, embedded pages, AI read endpoints, and protected CSV exports.
