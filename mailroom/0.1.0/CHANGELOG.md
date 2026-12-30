# Changelog

## 0.1.0 (2026-12-29)

### Initial Release
- **Inbound Intake & Shelf Tracking**: Continuous barcode/QR scan intake with carrier/waybill deduplication, multi-unit `package_units` support, shelf assignment & relocation, cold-chain / valuable / damaged flags, damage photo upload with automated retention cleanup (dispute-frozen exempt), and unclaimed queue.
- **Pickup Codes, Proxy Grants & Security**: Rotating personal pickup codes and QR vouchers, one-time revocable proxy grants with masked invitee view, valuable-parcel proxy restriction, short-code brute-force cooldown, immediate old-code invalidation on reassignment/revocation/void, and strict per-site isolation for front-desk clerks.
- **Outbound, Disputes & Cost Allocation**: Partial unit handover, carrier return receipts, mispickup dispute tracking with supervisor-witnessed return and immutable custody log, plus outbound shipping request workflow and department fee allocation export.
- **Inventory Counts & Printing**: Shelf CSV import, shift handover counts with automatic custody-event reconciliation for parcels picked mid-count, batch label & handover sheet printing, overdue reminders, OpenAPI 3.1 contract, and bilingual AI knowledge base.
