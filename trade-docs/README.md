# Trade Documents (`trade-docs`)

Export trade documentation workbench for merchandising, sales, document review, and freight forwarding collaboration.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Trade Documents (`trade-docs`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Highlights
- **Master Data & Templates**: Bilingual Shipper/Exporter, Consignee, Notify Party, Incoterms (with version & named place), ports, shipping marks, HS codes with leading-zero preservation, origins, box templates, and CSV/XLSX import with formula-injection protection.
- **Order Consolidation & Packing Engine**: Multi-order consolidation and split shipments with strict server-side allocation cap enforcement; mixed cartons with header-level CBM calculation (never double-counted per SKU), unique carton numbering per shipment, and strict net-weight ≤ gross-weight checks.
- **Four-Document Workbench**: Linked Commercial Invoice (CI), Packing List (PL), Shipping Instruction (SI), and Packing Details (PD) with automatic affected-draft flagging, cross-document conflict checks, English amount-in-words validation, and live A4 paginated preview.
- **Immutable Snapshots & Revision Diffs**: Draft watermarks, frozen snapshots upon issuance (subsequent master data edits never contaminate issued revisions), full set revisions with field-level diff comparison, and void/supersede audit logs.
- **Forwarder Time-Limited Share Pack**: High-entropy revocable read-only share tokens with QR code and embeddable `<iframe>` snippet (`?embed=1&hideHeader=1&theme=light|dark&lang=zh|en`); internal costs and notes are strictly excluded.

## Boundary Notice
This plugin focuses on export trade documentation preparation, cross-document validation, immutable version distribution, and A4 print / XLSX / ZIP export. It does not issue tax invoices, execute direct customs declaration, or sign carrier original bills of lading.
