# Inventory & Warehouse

Managing stock in shared spreadsheets breaks the moment two people ship from the same shelf or a warehouse runs dry unnoticed. Keep every warehouse, stock order, cost calculation, and stocktake in one live ledger that stops overselling before it happens.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Inventory & Warehouse Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **Multi-Warehouse Ledger & Oversell Guard**: Track stock separately across headquarters, branch warehouses, and supply rooms with assigned custodians. Outbound and transfer orders check live warehouse availability first and block the order if stock is short—no negative inventory.
- **Four Core Orders & Immutable Movement Log**: Handle purchase receipts, sales/internal issues, inter-warehouse transfers, and stocktakes. Enter counted quantities during a stocktake to calculate surplus or shortage and post balancing entries automatically, with every move recorded by order, warehouse, handler, and timestamp.
- **Moving-Average Costing & Gross Profit**: Each purchase receipt recalculates the weighted average unit cost automatically, so outbound sales show live margin and the board highlights stock valuation by site, top-profit SKUs, and slow-moving inventory.
- **Low-Stock Alerts & Persistent Badge**: Items below their safety threshold stay counted on the app's red badge until restocked. Push low-stock alerts to your purchasing chat group or spin up a replenishment task straight from any short SKU.
- **Bulk Import, Shelf Barcodes & 3-Sheet Excel**: Import SKU catalogs from an Excel template, print A4 barcode and QR shelf stickers with custom copy counts per item, and export a 3-sheet Excel workbook covering live stock by site, movement history, and profit summaries.

## Ideal For

- E-Commerce & Trading Teams: multi-warehouse stock control, oversell prevention, and margin tracking
- Admin & IT Supply Rooms: office supplies, company swag, and spare hardware checkouts with restock alerts
- Operations & Project Teams: raw material intake, project drawdowns, and periodic physical counts

## Quick Start

1. Open **Inventory** from your workspace App Center, set up your locations in **Sites**, then add items or bulk-import your catalog with safety thresholds in **SKUs**.
2. Create Purchase, Sales/Issue, Transfer, or Stocktake documents in **Orders**—stock quantities and unit costs update the moment an order is posted.
3. Add suppliers, customers, and your default purchasing alert group in **CRM**; watch **Board** for low-stock and slow-moving items, print A4 shelf stickers from **SKUs**, and click **Export XLSX** whenever finance needs a full reconciliation.

<!-- github-only-start -->
---

## About DooTask

This plugin is built for **[DooTask](https://github.com/kuaifan/dootask)**, an open-source project collaboration and team messaging platform. Install it with one click from the DooTask App Store.

- Main Repository: [https://github.com/kuaifan/dootask](https://github.com/kuaifan/dootask)
- Website: [https://www.dootask.com](https://www.dootask.com)
<!-- github-only-end -->
