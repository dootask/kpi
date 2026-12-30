---
id: cs-howto-low-activity-renewal
locale: en
feature: signals-and-renewals
related_tools:
  - listCsSignals
  - listCsRenewals
  - getCsPortfolioMetrics
last_verified: 2026-12-29
---

# Low-Activity Risk Recovery and Renewal Cycle Management

## Target Roles
- CSM (triage signals, acknowledge, launch recovery playbooks, record renewal follow-ups), CS Lead / Reviewer (confirm renewal outcomes).

## Risk Signals & Recovery Workflow
1. **Inspect Signals**: Call `listCsSignals` filtered by `state` (`open` or `acknowledged`).
2. **Episode Deduplication**: Consecutive low-activity periods on the same service instance maintain a single active signal (`episode_no`) rather than spamming duplicate alerts. Acknowledging a signal records an owner and next step, but keeps the risk active until underlying data recovers.
3. **Resolution & New Episode**: Once metrics recover, the episode resolves (`resolved`). If risk recurs later, a new `episode_no` is opened.
4. **Human-Confirmed Recovery Playbooks**: Launch a recovery playbook with explicit reason, owner, next contact date, and escalation path.

## Renewal Cycle & Confirmation Workflow
1. **Lifecycle**: `upcoming` → `engaging` → `pending_confirmation` → `renewed` / `churned` / `deferred`.
2. **No Auto-Churn on Expiry**: Passing the due date (e.g., 2027-06-30) keeps the cycle in `pending_confirmation` until confirmed.
3. **Confirmation Gates**:
   - `renewed` requires either a verified formal contract reference or independent dual-person confirmation, generating exactly one next renewal cycle.
   - `deferred` requires an explicit `revisit_on` date.

## Forbidden Actions & Sanitized Counterexample
- AI must never contact customers automatically, issue quotes, or call `confirmRenewalOutcome`.
- Sanitized example: Portfolio renewal rollups report CNY and USD separately and never mix currencies.
