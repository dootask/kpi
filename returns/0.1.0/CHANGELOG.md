# Changelog

## 0.1.0

- Initial release of Returns & RMA reverse fulfillment workspace.
- Added policy engine (return/exchange windows by delivery date, channel & SKU rules, non-returnable categories, gift/bundle linkage, serial & photo requirements, independent shipping refund caps) and UTF-8 BOM order history CSV import.
- Implemented strict server-side quota conservation (`eligible = fulfilled - settled - in_flight`) under SQLite WAL transactions, immediate quota release on reject/cancel, and audited reopen.
- Implemented multi-parcel warehouse scanning, Warehouse Big-Scan Mode, blind-count inspections, missing/wrong/damaged quarantine, QC adjudication, unauthorized arrival staging, and partial-parcel refund protection (blocks full refund until all parcels arrive and pass inspection).
- Implemented integer-cent promo discount allocation, global unique refund receipt deduplication, out-of-stock exchange-to-refund conversion with single-remedy locking against double compensation, printable thermal/A4 return labels, and embeddable self-service customer portal.
