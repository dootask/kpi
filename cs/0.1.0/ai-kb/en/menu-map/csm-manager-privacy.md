---
id: cs-menu-csm-manager-privacy
locale: en
feature: navigation-and-permissions
related_tools:
  - getMe
  - getDashboard
  - getCsPortfolioMetrics
last_verified: 2026-12-29
---

# Navigation Map and Role Privacy Matrix

## Target Roles
- CSM, Delivery Reviewer, CS Lead, Restricted Sales / Read-Only Account.

## Primary Navigation Tabs
| Tab | Responsibilities | Related Tools |
|---|---|---|
| Portfolio | Customer accounts, health summary, service periods, handoff/merge, CSV import | `listCsCustomers`, `getCsCustomer`, `createCsCustomerDraft` |
| Signals | Deduplicated low-activity / missing-data / renewal-blocker episodes and recovery playbooks | `listCsSignals` |
| Success Plans | Onboarding & adoption plans, milestone evidence submission, independent verification, extensions | `listSuccessPlans`, `createSuccessPlanDraft` |
| Renewals | Upcoming/pending renewal queue, follow-ups, formal or dual-person outcome confirmation | `listCsRenewals`, `getCsPortfolioMetrics` |
| Scoring & Settings | Versioned scorecards, weights/freshness/thresholds, settings, and append-only audit trail | `listHealthScorecards`, `getSettings` |

## Column-Level Privacy & Access Control
- **Contact phone/email and reference contract amounts** require explicit sensitive viewer authorization. Unauthorized sales accounts, read-only users, and AI receive masked values (`***`) across detail, list, and export endpoints.
- System administrators do not automatically inherit sensitive contact read permissions unless explicitly configured.
- All state-changing approvals, milestone verifications, scorecard publishing, account merges, and renewal outcome confirmations require authorized human review in the UI and are never delegated to AI.
