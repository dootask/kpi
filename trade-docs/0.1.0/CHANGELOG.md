# Changelog

## 0.1.0
- Initial release of Trade Documents workbench:
  - Bilingual master data (Shipper, Consignee, Notify Party, Goods with HS codes & origins, Box Templates, Source Orders, and Document Templates) with CSV/XLSX import and formula-injection protection.
  - Multi-order consolidation and split-shipment allocation cap enforcement.
  - Mixed-carton packing engine computing volume strictly at the package header level (`math/big` exact meter conversion) and enforcing net weight <= gross weight and unique carton ranges.
  - Four-document linked workbench (Commercial Invoice, Packing List, Shipping Instruction, Packing Details) with cross-document validation, English amount-in-words verification, A4 paginated preview, and XLSX/ZIP export.
  - Immutable issued document snapshots, full-set revisions, revision diff comparison, void records, and revocable forwarder read-only share packs with QR code & `<iframe>` embed support.
