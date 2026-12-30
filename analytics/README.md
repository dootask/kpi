# Product Analytics

Privacy-first product and website conversion analytics workspace for product, growth, and engineering teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Product Analytics Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Consent-Gated Anonymous Collection**: Self-hosted lightweight tracking script (`/sdk/pa.js`) with automatic SPA route deduplication, domain allowlist, bot/internal traffic filtering, URL path templatization (e.g., `/orders/:id`), and strict UTM/property allowlists. Raw IP addresses, raw query strings, and form values are never stored.
- **Sessionization, Ordered Funnels & Cohort Retention**:
  - Automatic 30-minute idle session splitting and 48-hour late-event session recomputation;
  - Ordered non-consecutive per-session funnels (each session counted at most once per step; out-of-order and cross-session sequences never inflate conversion);
  - First-visit Day-1 / Day-7 cohort retention computed strictly on consented visitors within elapsed observation windows, visually distinguishing empty, pending observation, suppressed (`< 10`), and numeric `0%` states.
- **Historical Import Isolation**: CSV import for historical daily rollups is strictly isolated from live events and never contaminates funnel or cohort retention metrics.
- **Privacy Suppression & Frozen Reports**: k-anonymity suppression masks any dimension row or cell with fewer than 10 sessions in frozen shared reports, embedded views (`?embed=1`), and protected CSV exports.
- **Workspace Collaboration**: Assign site analysts from the organization directory, push weekly summaries to group chats, configure dual-condition (traffic threshold + period drop %) alerts, and create follow-up tasks directly from funnel insights.
