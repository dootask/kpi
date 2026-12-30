---
id: lunch-faq-en
locale: en
feature: faq
related_tools: [previewMealOrder, getMySubsidy, getBatchTotals]
last_verified: 2026-12-29
---

# Frequently Asked Questions

## Q1: How are cross-day cutoffs enforced?
Cross-day supper slots bind to their configured `serviceDate`. The backend compares real-time server timestamps directly against `cutoffAt` inside write transactions—never relying on whether a background auto-lock job has executed yet.

## Q2: Whose subsidy is charged for proxy and guest orders?
- **Employee (`employee`)**: Deducts from the meal owner's personal subsidy in integer cents, capped at the meal's actual price (e.g., ¥12 meal under ¥20 allowance reserves ¥12 and restores ¥12 on cancel).
- **Department (`department`)** and **Company Guest (`company_guest`)**: Do not consume personal employee subsidies and are tracked separately in settlement reports.

## Q3: What happens after lock, during emergency halts, or if a meal is unclaimed?
- Initial snapshots remain immutable; post-lock changes require supplement or approved reduction batches.
- Unclaimed meals after pickup window close are billed by default and counted toward waste rate.
- Emergency meal halts atomically refund all affected orders' subsidies and bypass personal DND settings for notifications.

## Q4: What can the AI assistant do?
AI tools are strictly scoped to read/preview operations (`listMenus`, `previewMealOrder`, `getMySubsidy`, `getBatchTotals`, `getMe`, `getDashboard`). Destructive or financial write operations require authorized human confirmation in the UI.
