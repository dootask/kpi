## 0.1.0 (2026-12-26)

- Initial release of **Inventory & Warehouse** (`inventory`) for DooTask v2.
- **SKU Catalog & Multi-Warehouse Valuation**: Global SKU code unique lock (`HTTP 409 SKU_DUPLICATE`), per-warehouse stock distribution, moving weighted average costing, QR + Code 128 barcode generation, A4 batch shelf sticker printing, and `.xlsx` template download & batch SKU import.
- **4 Standard Stock Orders with Anti-Oversell Locks**: Purchase Inbound (auto moving weighted average cost), Sales/Issue Outbound (gross profit & margin + `HTTP 409 INSUFFICIENT_STOCK` lock), Cross-Warehouse Transfer (atomic source/target ledger pair), and Inventory Stocktake (surplus/deficit auto adjustment).
- **Immutable Stock Movement Ledger**: Full traceable ledger across warehouses, SKUs, and order types.
- **Counterparty Management & Low-Stock Alerts**: Supplier/customer archives, live menu badge for shortage count (`badge_clear_on_open: false`), one-click procurement group alert cards, and DooTask `addTask` replenishment task creation.
- **Profit & Turnover Dashboard + 3-Sheet Excel Export**: Real-time stock valuation, 7/30-day trends, gross profit metrics, shortage & slow-moving rankings, and lazy-loaded 3-sheet `.xlsx` export via 60s one-time short links.
- **100% MoonBit 1.0 Native Backend**: Single static binary on distroless with SQLite WAL and pre-compressed `.br`/`.gz` SPA hosting.
