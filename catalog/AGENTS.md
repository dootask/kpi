# Product Catalog PIM (`catalog`) — Project Memory

- **AppID**: `catalog` (CN: 商品资料 PIM / EN: Product Catalog PIM)
- **Layout**: Flat A-type plugin repository (`0.1.0/`, `src/backend`, `src/frontend`, `.build.yml`)
- **Backend**: Go 1.25 (`CGO_ENABLED=0`, `net/http`, `database/sql` + `modernc.org/sqlite` WAL + `PRAGMA foreign_keys=ON`, `golang.org/x/net/html`), single binary in Alpine 3.20 runtime image (`dootask/catalog:0.1.0`).
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 + Radix UI + Lucide + QRCode, precompressed `.br` & `.gz` static assets served with `Accept-Encoding` negotiation.
- **Explicit Boundaries & Invariants**:
  - Does NOT register or implement host global `search:` protocol.
  - Strict SPU/SKU separation; extending variants never mutates existing SKU codes; archiving a product never releases SKU codes; active non-empty barcodes obey partial unique index (`status = 'active'`).
  - Preserves leading zeros on codes and barcodes in storage, CSV import, and CSV export (with formula-injection protection).
  - Locale fallback is displayed honestly in preview and never counts toward target locale completeness.
  - Exact completeness denominator = satisfied applicable required items / total applicable required items; hard validation blocks channel export even when completeness is high.
  - Revision workflow (`draft -> in_review -> approved -> published`, `returned` creates new draft, old `published -> superseded`) enforces author != reviewer separation; published revisions freeze SKU, locale, and media manifests immutably.
  - Expired/revoked media licenses allow base product editing but block channel export and public share creation/access, pinpointing the offending asset.
  - Public product projections (`/public/products/{token}`) serve only published projection fields and share-scoped media; revoking a share immediately rejects subsequent page and media fetches.
  - UI follows `UI_GUIDELINES.md`: transparent `body`, semantic tokens, dual-effect `useAnimatedPresence` with `offsetHeight` flush, `@media (pointer: coarse)` inside `@layer components`, never hijacks `Cmd/Ctrl+K`, right drawers with left close button and `holdDrawerCapsule()`, independent `<Suspense>` per lazy drawer.
