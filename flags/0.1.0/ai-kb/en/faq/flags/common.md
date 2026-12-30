---
id: flags.common.faq.en
title: Offline Fallback, Missing Attributes, and Common Error FAQ
type: faq
feature: flags
scope: end-user
locale: en
aliases:
  - What happens when an SDK client is offline for over 5 minutes
  - Why did production approval fail with 403 or cycle detected 422
  - How are missing subject attributes handled during evaluation
related_tools: [getClientFreshness, simulateEvaluation]
related_pages: [application]
prerequisites:
  - An active environment read-only SDK token
negative:
  - Polling SDK caches cannot guarantee instantaneous shutoff on already-disconnected clients
  - Lightweight client evaluation never logs raw subject attributes or PII
last_verified: v1.11.0
---

# Offline Fallback, Missing Attributes, and Common Error FAQ

## How does offline fallback work?
- Server SDK consumers poll `/api/sdk/v1/snapshot` every **30 seconds** with `If-None-Match`. Unchanged snapshots return `304 Not Modified` with minimal overhead.
- During brief outages within the **5-minute hard expiry** window, clients continue serving the last known good snapshot. Once offline beyond 5 minutes, clients must fall back safely to each flag's default value (`offline_hard_expired`).

## What happens when attributes or subjectKey are missing?
- **Missing attributes**: Conditions referencing absent or `null` attributes safely evaluate to `false` without throwing errors.
- **Missing `subjectKey`**: Any rule requiring `< 100%` percentage bucketing or weighted multivariate selection is skipped (`missing_subject_key`) and never matched randomly.

## Common Error Codes
- **403 `self_approval_forbidden`**: Production changes and kill-switch recoveries require a second reviewer; authors cannot approve their own submissions.
- **422 `cycle_detected`**: Prerequisite flags form a loop (e.g., A->B->A or A->B->C->A). Remove the cyclic dependency before saving.
- **422 `schedule_overlap`**: Submitted rollout windows intersect with another scheduled step. Adjust timestamps so windows are strictly separated.
