# Returns & RMA

A reverse fulfillment & RMA workspace built for customer support, warehouse receiving/inspection, quality control, and finance teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Returns & RMA Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Policy & Order Ledger**: Import order & shipment histories via UTF-8 BOM CSV with Largest-Remainder integer-cent promotional discount allocation. Configure return/exchange windows from delivery date, non-returnable categories, gift & bundle linkage, serial & photo evidence rules, and independent shipping refund caps.
- **Strict Quota Conservation**: Every RMA creation and reopen executes inside a serializing transaction enforcing `eligible = fulfilled - settled - in_flight` per order line. Rejecting or cancelling immediately releases unused quota.
- **Multi-Parcel Receiving & Blind Inspection**: Support Warehouse Big-Scan Mode, barcode parcel receiving, blind-count actual vs expected variance highlighting, missing/wrong/damaged quarantine bins, QC adjudication, unauthorized arrival staging, and printable thermal/A4 return labels.
- **Zero Premature Full Refunds & Zero Double Compensation**: When an RMA expects multiple parcels and only part has arrived, full RMA refund is strictly blocked while partial refund for inspected & passed lines is allowed. Out-of-stock exchanges can safely convert to refunds with a single-remedy lock that strictly forbids both shipping a replacement and issuing a refund.
- **Unique Refund Receipts & Self-Service Portal**: Deduplicate manual refund receipt numbers globally, cap cumulative refunds to original net paid cents, and share an embeddable self-service customer portal (Order # + Verification Code or revocable invite link + QR code + `?embed=1` iframe).
