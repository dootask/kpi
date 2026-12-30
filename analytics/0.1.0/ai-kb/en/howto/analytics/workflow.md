---
id: analytics.workflow.howto.en
title: How to Set Up Tracking, Build Funnels, and Share Frozen Reports
type: howto
feature: analytics
scope: end-user
locale: en
aliases:
  - how to install tracking script
  - how to build a conversion funnel
  - how to share or embed analytics report
  - how to import historical daily csv
related_tools: [getSiteSummary, runSavedFunnel, getIngestHealth]
related_pages: [application]
prerequisites:
  - Site Admin or Analyst role on the target site
negative:
  - Public frozen shares do not allow arbitrary drill-downs or raw event downloads
  - Historical CSV imports cannot be used to compute funnels or cohort retention
last_verified: v0.1.0
---

# Core Workflows

## 1. Install the Self-Hosted Collection Script

1. Open the **Sites** tab to create or configure a site with your Domain Allowlist, Path Templatization rules (such as `^/orders/[0-9]+$ => /orders/:id`), and UTM/Property allowlists.
2. Click **Verify Setup** in the top bar to copy the self-hosted `/apps/analytics/sdk/pa.js` snippet (zero third-party SDKs, native `sendBeacon`/`fetch`, SPA route deduplication).
3. Run the built-in **Simulate Collection Event** tester to verify consent gates, bot UA filtering, and automatic stripping of raw IPs, query strings, form values, and unlisted properties.

## 2. Create Ordered Funnels & Follow-Up Tasks

1. Go to **Funnels & Cohorts -> Ordered Funnels** and click **New Funnel** to define ordered steps (e.g., `page_view -> add_to_cart -> checkout_start -> order_paid`).
2. Inspect overall conversion, step-to-step drop-offs, and median duration, or click **Create Task** to prefill a workspace follow-up task with the funnel name, date window, and conversion delta.

## 3. Share Frozen Snapshots & Import Historical CSV

- **Freeze & Share**: Create a time-limited, optionally passcode-protected snapshot with a dual-tab modal (**Link & QR Code** and **Embed on Site** with `?embed=1&hideHeader=1`). Revoking takes effect immediately.
- **Historical CSV Import**: In the **Reports** tab, preview and import daily summary CSVs into isolated historical rollups without contaminating live funnels or retention.
