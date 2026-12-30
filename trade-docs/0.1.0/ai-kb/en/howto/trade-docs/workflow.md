---
id: trade-docs.workflow.howto
title: How to Consolidate Orders, Pack Mixed Cartons, Validate, Issue, and Share
type: howto
feature: trade-docs
scope: end-user
locale: en
aliases:
  - How to create a draft shipment and allocate orders
  - How to pack mixed cartons and validate four documents
  - How to issue snapshots and compare revisions
  - How to share a time-limited forwarder document pack
related_tools: [draftShipment, getShipmentTotals, validateDocumentSet, diffDocRevisions]
related_pages: [application]
prerequisites: [trade-docs.overview.concept]
negative:
  - AI tools only support reading, totals calculation, cross-doc validation, revision diffing, and draft creation; issuance and external sharing require UI confirmation
last_verified: "0.1.0"
---

# Standard Operating Workflow

## 1. Create Shipment & Allocate Orders
1. Open **Shipments** and click **New Shipment** (or **Copy** an existing shipment — document numbers and dates are automatically reset and signature stamps are cleared).
2. In **Workbench → Order Allocations**, add one or more source order lines; remaining unallocated quantities are enforced server-side.

## 2. Pack Cartons & Mixed SKUs
1. In **Packing & Cartons**, add a package header using a box template or custom L×W×H (cm), carton range, and gross weight.
2. Add multiple SKU lines into the same carton header for mixed packing; CBM is calculated once per carton header and net/gross weight and CI-vs-PL quantities are checked live.

## 3. Validate & Issue Immutable Snapshot
1. Run **Cross-Doc Validation** to pinpoint any quantity, amount, carton count, net/gross weight, currency, Incoterm, or consignee conflicts across CI, PL, SI, and PD.
2. Once zero blocking errors remain, a Document Supervisor clicks **Issue Snapshot** to freeze Rev #1 without draft watermarks.
3. For post-issue changes, create a **New Revision** to produce a linked set (e.g., Rev #2) and inspect field-level changes in **Revision Diff**.

## 4. Share with Freight Forwarder
1. Click **Share** on an issued revision, select permitted document types and expiry, and use the dual-tab Share dialog to copy the read-only link/QR code or embed `<iframe>` code.
2. Revoke any share token at any time; revoked links immediately return a neutral unavailable notice.
