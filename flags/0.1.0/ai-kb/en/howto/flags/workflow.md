---
id: flags.workflow.howto.en
title: Production Dual Review, Progressive Rollout, and Kill Switch Guide
type: howto
feature: flags
scope: end-user
locale: en
aliases:
  - How to publish a feature flag change to production
  - How to schedule 5 to 100 percent progressive rollout
  - How to trigger emergency kill switch and recover safely
related_tools: [listFlags, diffRevisions, simulateEvaluation]
related_pages: [application]
prerequisites:
  - Assigned edit or reviewer permissions for the target environment
negative:
  - Authors cannot self-approve production changes; the server enforces HTTP 403
  - Copying rules across environments never copies SDK tokens or credentials
last_verified: v1.11.0
---

# Production Dual Review, Progressive Rollout, and Kill Switch Guide

## Dual-Person Production Review
1. Select the **Prod** environment in the header switcher and verify the production warning banner is visible.
2. Open the flag detail drawer, update prerequisites, exclusions, or ordered rules, enter a change summary, and click **Submit for Review**.
3. The server computes field-level diffs and evaluates representative sample subjects for impact preview before queueing a pending revision.
4. A second authorized reviewer opens **Releases**, inspects the diff and sample impact, and approves publication. Self-approval by the original author is strictly rejected.

## Progressive Rollout Schedules
- Inside the flag drawer's **Progressive Rollout** tab, apply the `5% → 20% → 50% → 100%` preset or configure custom non-overlapping windows.
- Overlapping time windows are rejected automatically. Before executing any step, the background scheduler verifies both the latest revision number and kill-switch status.

## Emergency Kill Switch and Recovery
- Click **Kill Switch** from the flag row or detail drawer, enter an incident reason, and confirm.
- The flag shuts off immediately, increments its revision, and cancels all pending rollout steps so stale workers can never override the stop.
- Re-enabling a killed flag requires submitting a fresh review workflow, or rolling back to a known-good historical snapshot (creating a new incrementing revision).
