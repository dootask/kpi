---
id: shopfloor-howto-workflow-en
locale: en
feature: shopfloor-workflow
related_tools:
  - listWorkOrders
  - getWorkOrderDetail
  - previewReport
  - getLotTrace
last_verified: "2026-12-29"
---

# Standard Workflow: Release, Split, Scan Report, Handoff & Rework

## 1. Creating & Releasing Work Orders
1. Open **Orders** → **New Order**, choose an active route and planned quantity, and keep **Release immediately** checked to freeze the route version and create the main lot QR code.
2. For batch onboarding, switch to **CSV Batch Import** (`wo_no,route_code,planned_qty,priority,shift_date,due_date,customer_ref,notes,auto_release`), run **Dry-Run Preview**, and commit once validated.

## 2. Splitting Lots
In the Work Order detail drawer, click **Split Lot** on any lot with `WIP > 1`. The server atomically moves quantity into a child split lot while recording parent-child lineage in `lot_links`.

## 3. Glove-Friendly Scanning & Handoff
1. In **Scan**, scan a lot barcode (`LOT-...`) or transfer token (`TRF-...`). Enter Good / Hold / Scrap / Material via the large numeric keypad and submit; idempotency keys prevent duplicate production on rescans.
2. Non-terminal steps hand off retained good units to the next adjacent step, generating a transfer token for downstream scan-receive.

## 4. Quality Disposition & Rework
In **Quality**, QA inspectors dispose held quantities via **Release Good**, **Scrap**, or **Rework Sub-lot** (which spawns an independent `*-RW*` lot starting at the chosen target step).
