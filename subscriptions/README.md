# Subscriptions

Recurring Expense, Seat Optimization & Renewal Ledger for Teams.

Manage company domains, SSL certificates, cloud servers, SaaS memberships, AI/API credits, broadband, and office rent in one unified ledger. Normalize monthly and annual fixed costs across currencies, allocate shared spend across departments, enforce annual department budget caps, track renewal price hikes, reclaim idle software seats, batch-import existing spreadsheets, convert upcoming renewals into workspace tasks, and prevent accidental zombie auto-renewals.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Subscriptions Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **Unified Recurring Ledger & Batch Import**: Track domains, SSL certificates, cloud infrastructure, SaaS tools, AI/API quotas, broadband, and property rent with vendor, department, billing cycle (monthly / quarterly / semi-annual / annual / custom days), multi-currency FX conversion to CNY, auto-renew flag, owner, alert group chat, and lifecycle status (`active`, `expiring`, `paused`, `archived`). Download standard `.xlsx` / `.csv` templates and batch-import existing ledgers with row-level validation and duplicate skipping.
- **Software Seats & Idle Waste Reclaim**: Enable seat management (`seatTotal`, `seatUnitPrice`) to track member assignments (`active`, `idle`, `reclaimed`), visualize seat utilization (`14/20 seats`, idle counts), calculate reclaimable monthly/annual cost waste, assign members from the organization directory, and reclaim idle seats in one click with confirmation.
- **Department Annual Budgets & Multi-Department Cost Allocation**: Split shared infrastructure, AI API pools, or office rent across multiple departments by percentage (totaling 100%). Set annual budget limits and warning thresholds per department with real-time post-allocation progress bars and over-budget red alerts.
- **Renewal Price-Change & Hike Tracker**: Automatically log historical subscription prices on creation, edits, and renewals; highlight renewal price hikes (e.g., `+18.5% Hike`) and annualized cost deltas in the dashboard and detail drawer.
- **Renewal Calendar, Alerts & One-Click Renewal Tasks**: Visualize scheduled renewals by month, send 30 / 7 / 1-day idempotent direct message and group chat alerts, archive payment receipts (JPG/PNG/WebP/PDF), export CSV/Excel reports, and open a pre-filled workspace task (`addTask`) directly from any subscription detail drawer.
- **AI Ready**: Ships with OpenAPI definitions and bilingual knowledge base articles for workspace AI assistants.
