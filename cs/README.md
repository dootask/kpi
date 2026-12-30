# Customer Success

Post-sale customer success and renewal health workbench designed for Customer Success Managers (CSMs), delivery leads, renewal owners, and CS managers.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Customer Success Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Post-Sale Handoff & Account Segmentation**: Onboard paying customers with service instances, service periods, contract references, key contacts, and success goals. Supports CSM handoff preview/transfer, non-cyclic account merge preserving aliases and service instances, and column-level authorization for sensitive contact fields and reference amounts.
- **Success Plans & Evidence-Gated Milestones**: Manage onboarding, activation, adoption, and value review milestones with baseline, target, due date, and evidence requirements. Independent verification enforces submitter/reviewer separation; extensions always preserve original due dates.
- **Versioned Health Scorecards & Coverage Transparency**: Configure segment scorecards whose weights sum strictly to 100% (default: Activity 40%, Key Adoption 25%, Support Burden 20%, Customer Feedback 15%). Stale observations expire as missing data; coverage below 80% is classified as `unknown`, and 80%–99% displays an explicit estimated score with missing dimensions. Historical snapshots are immutable.
- **Risk Signals & Recovery Playbooks**: Deduplicate consecutive low-activity, missing-data, or key-contact churn signals per episode. Acknowledging a signal does not mark it resolved; resolved episodes open a new episode if risk recurs. Launch human-confirmed recovery playbooks with clear next steps.
- **Renewal Workbench & Multi-Currency Portfolio Metrics**: Track renewal cycles (90/60/30-day reminders), intent, blockers, and follow-ups. Expired cycles remain `pending_confirmation` instead of auto-churning. Marking `renewed` requires a verified formal contract reference or independent dual-person confirmation. Portfolio totals are strictly separated by currency.
- **CSV Import & Audit Trail**: Preview and commit customer or metric imports with row-level validation, formula-injection-safe CSV export, and append-only audit logs.
