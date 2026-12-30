---
id: lunch-workflow-en
locale: en
feature: ordering-and-catering
related_tools: [listMenus, previewMealOrder, getMySubsidy, getBatchTotals]
last_verified: 2026-12-29
---

# Core Workflows

## 1. Employee Ordering
1. Open **Order**, choose campus, date (today through +6 days), and meal type.
2. Select a dish to open the right-side drawer for options, pickup point, and live subtotal/subsidy/self-pay preview.
3. Modify or cancel anytime before cutoff; failed modifications roll back atomically and keep original portions intact.

## 2. Catering Operations & Vendor Projection
1. In **Catering**, schedule meal slots, copy weekly menus (automatically skipping site holidays and vendor rest days), or import via CSV with dry-run validation.
2. Lock a slot to freeze per-vendor prep snapshots; create separate supplement/reduction batches after lock without mutating initial snapshots.
3. Generate timed read-only vendor links or `?embed=1` iframe snippets showing only aggregated counts (zero employee PII).

## 3. Pickup Verification & Settlement
1. Use **Pickup** with camera QR scan (brief anti-duplicate lock) or manual short code to verify portions atomically.
2. Use **Settlement** to review vendor/employee totals, waste rates, subsidy policies, and export UTF-8 BOM CSV monthly reports.
