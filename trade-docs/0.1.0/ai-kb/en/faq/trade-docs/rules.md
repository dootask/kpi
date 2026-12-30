---
id: trade-docs.rules.faq
title: FAQ: Mixed-Carton CBM, Split Over-Allocation, Header Edits & Revoked Shares
type: faq
feature: trade-docs
scope: end-user
locale: en
aliases:
  - Why does a mixed carton with 2 SKUs keep 1m3 volume
  - Why was my split shipment rejected for over-allocation
  - Will editing shipper header change issued invoices
  - What happens after revoking a forwarder share token
related_tools: [getShipmentTotals, validateDocumentSet, diffDocRevisions]
related_pages: [application]
prerequisites: []
negative:
  - Public share links never expose internal unit costs or internal notes
  - Document templates prohibit macros, scripts, and external URLs
last_verified: "0.1.0"
---

# Frequently Asked Questions

### Q1: A single 100×100×100 cm (1 m³) carton holds 2 SKUs — why is total volume still 1.000 m³?
CBM is strictly computed at the **package header** level (`(L/100) × (W/100) × (H/100) × carton_count`), never summed per SKU line inside the carton.

### Q2: Order quantity is 100 PCS, shipment 1 allocated 60 PCS, why did allocating 41 PCS in shipment 2 fail?
Total allocations across all non-voided shipments cannot exceed the order line quantity (`60 + 41 = 101 > 100`). The server blocks the request (`422`/`409`) and reports the exact remaining quantity (40 PCS).

### Q3: If I update our company English header or address, will previously issued invoices change?
**No.** Issued revisions are stored as immutable JSON snapshots. Printing, XLSX export, ZIP packs, and forwarder share views for an issued revision always read from that frozen snapshot.

### Q4: Why is issuance blocked when gross weight is less than net weight?
Gross weight (goods + packaging) must always be greater than or equal to net weight. Fix the carton weights and re-run cross-document validation before issuing.

### Q5: What does a forwarder see after a share token is revoked or expires?
Both revoked and expired tokens return the exact same neutral unavailable message without exposing shipment numbers, parties, or internal data.
