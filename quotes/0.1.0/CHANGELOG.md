## Initial Release

- **Product & Service Price Catalog**: Manage SKUs, specifications, units, standard unit prices, default tax rates, and internal cost prices; supports live search insertion in quote editor and `.xlsx` bulk import/export.
- **Sales Quotes & Periodic Statements (Invoices)**: Multi-line auto-calculation for line discounts, order discounts, multi-currency (`CNY`/`USD`/`EUR`/`HKD`), VAT separation (`0%`/`6%`/`9%`/`13%`), and real-time internal cost & gross margin tracking.
- **Multi-Version Revisions (`v1 → v2 → v3`)**: One-click revision cloning with full history preservation and price delta comparison.
- **Login-Free Customer Portal & Electronic Signature**: Cryptographic share links (`/apps/quotes/q/:token`) with dual-tab Link/QR + Embed dialog, optional passcode & expiry, view count tracking, HTML5 Canvas handwritten signature / stamp confirmation, server-side SHA-256 tamper lock (`HTTP 409 QUOTE_LOCKED`), revision feedback loop, and instant DooTask notifications.
- **A4 Print/PDF, Follow-up Tasks & Excel Export**: Commercial A4 print view with bank details, RMB uppercase amount, and verified signature certificate; one-click DooTask `addTask` trigger; dual-sheet `.xlsx` export via 60s one-time short link.
- **100% MoonBit 1.0 Native Backend**: Single-binary SQLite WAL server with pre-compressed `.br`/`.gz` static SPA hosting.
