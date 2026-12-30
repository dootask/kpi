---
id: trade-docs.overview.concept
title: Trade Documents Core Concepts: Four-Doc Set, Mixed-Carton Volume & Immutable Snapshots
type: concept
feature: trade-docs
scope: end-user
locale: en
aliases:
  - What is Trade Documents
  - How is mixed-carton CBM calculated
  - Multi-order consolidation and split shipment rules
  - What are immutable document snapshots
related_tools: [getMe, getDashboard, getShipmentTotals, validateDocumentSet]
related_pages: [application]
prerequisites: []
negative:
  - Does not replace quoting or direct electronic customs filing
  - Does not issue tax invoices or sign carrier original bills of lading
last_verified: "0.1.0"
---

# Trade Documents Core Concepts

## 1. Roles (Least-Privilege Additive)
- **Merchandiser**: Creates shipment batches, configures cartons/mixed packing, drafts linked documents, and runs imports/exports.
- **Sales Rep**: Verifies English cargo descriptions and HS codes, allocates source order quantities, and monitors shipment progress.
- **Document Supervisor**: Reviews cross-document validation reports, issues immutable snapshots, creates revisions, and grants forwarder shares.
- **Admin**: Manages bilingual party headers, templates, role bindings, and document voiding.
- **Forwarder (Read-Only Share)**: Views and downloads only authorized documents via a time-limited, high-entropy share token; internal costs and notes are never exposed.

## 2. Core Invariants
- **Header-Level Mixed-Carton Volume**: Dimensions are converted to meters first and summed as `(L/100) × (W/100) × (H/100) × package_count` using exact rational arithmetic (`math/big`). A `100 × 100 × 100 cm` (`1.000 m³`) carton containing 2+ SKUs strictly equals `1.000 m³`, never multiplied by SKU lines.
- **Consolidation & Split Cap**: Multiple orders can be consolidated into one shipment, or one order split across multiple shipments. The server enforces `SUM(allocated_qty) <= ordered_qty` inside a short SQLite transaction (e.g. `60 + 41 > 100` is blocked).
- **Net ≤ Gross Weight & Unique Cartons**: Every carton and shipment total must satisfy `net_weight_kg <= gross_weight_kg`; carton number ranges must not overlap within a shipment.
- **Immutable Snapshots**: Drafts show a `DRAFT` watermark. Issuance freezes all party headers, lines, packages, totals, amount-in-words, and template settings into an immutable JSON snapshot. Later master data edits never affect previously issued printouts, XLSX workbooks, or ZIP packs.
