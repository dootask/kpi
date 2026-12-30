## 0.1.0

- Initial release of **Inspect** (QR Code Equipment & Facility Inspection & Maintenance) for DooTask v2.
- 100% MoonBit 1.0 Native single-binary backend with SQLite WAL persistence, precompressed `.br`/`.gz` SPA serving, and periodic overdue inspection scanner.
- One-item-one-code equipment registry with cryptographic QR tokens, optional anti-spoof verification codes, anti-duplicate cooldowns, and batch A4 QR sticker printing (6/9 stickers per page).
- Custom checklist templates supporting 4 item types (Normal/Abnormal, Numeric Range with auto-anomaly detection & previous reading delta, Checkbox, Text) plus mandatory abnormal photo and live camera enforcement.
- Mobile 3-second QR check-in page (`/apps/inspect/scan/:code`) supporting both DooTask authenticated users and privacy-isolated external browsers, with real HTML5 Canvas photo watermarking.
- Full abnormal rectification & review closure workflow (`pending -> in_progress -> pending_review -> closed`), side-by-side before/after photo comparison, one-click DooTask maintenance task dispatch, missed-inspection alerts, real-time menu badge sync, and dual-sheet `.xlsx` export.
