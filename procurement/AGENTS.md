# Procurement Plugin Agent Guide

## Overview
- **Plugin**: `procurement` (中文名「采购管理」/ English `Procurement`)
- **Categories**: `finance`, `admin`
- **Tech Stack**:
  - Backend: 100% MoonBit 1.0 Native (`src/backend/`) + SQLite WAL (`moonbit-community/sqlite3`) + bundled `src/packages/plugin-kit` & `src/packages/dootask-tools`
  - Frontend: React 19 + Vite 7 + Tailwind CSS v4 + Radix UI + Lucide Icons + XLSX (`src/frontend/`)
  - Container: Multi-stage distroless image `dootask/procurement:<version>`, serving SPA + API on port `3000` (static dir `/app/public` with `.br`/`.gz` precompression, data dir `/app/data`)

## Core Business Modules
1. **Procurement Catalog & Agreement Pricing (`catalog_items`)**: Standardized SKUs, specs, units, categories, agreement reference prices, preferred suppliers, historical last/lowest purchase prices, validity windows, active/inactive toggle, and one-click catalog picker inside `RequestFormDrawer`.
2. **Purchase Requests (PR) & Amount-Tiered Multi-Level Approval (`approval_tiers`, `request_approval_steps`)**: Configurable 3-tier default rules (`≤ ¥10,000`, `¥10,000–¥50,000`, `> ¥50,000`), automatic tier matching & step generation upon PR submission, step-by-step approval progress bar with comments in `RequestDetailDrawer`.
3. **Multi-Supplier Quote Comparison**: Per-item matrix across suppliers, auto lowest-price badges (item + total), historical price baseline lookup & delta %, one-click winner selection.
4. **Purchase Orders (PO) & Goods Receipt / QC (GRN / QC)**: Converted from winning quote or approved PR, tax & total breakdown, partial/full delivery logging with `upload_guard` evidence attachments, one-click anomaly-to-task escalation via host `addTask`, and print preview.
5. **Returns & Quality Deductions (RMA) + Idempotent AP Offset (`rma_records`, `ap_adjustments`)**: Launch RMA (`return_refund` / `price_deduction` / `replacement`) from PO/GRN anomalies; confirming refund/deduction RMAs idempotently inserts a red-letter offset into `ap_adjustments`, deducts AP net total & unpaid balance (`Original PO − RMA Offset = Net Payable`), and applies a quality penalty to supplier QC scores.
6. **Purchase Invoices & Three-Way Matching (`purchase_invoices`)**: VAT special/general invoice registration with global invoice-number uniqueness check and scan upload; real-time three-way match bar (`Ordered vs Received vs Invoiced`) in PO & AP drawers; Excel/CSV export for both AP and input invoice ledgers.
7. **Suppliers & Performance Rating**: Directory, settlement terms, bank accounts, composite S/A/B/C & star rating incorporating on-time delivery, QC pass rate (with RMA penalty), and service score.
8. **Spend & Cost-Savings Analytics (`/api/analytics`)**: Cumulative bid savings amount & savings rate %, department/supplier spend distribution bars, total pending invoices, and cumulative RMA AP offsets.

## Build & Test Commands
- Backend tests: `cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- Backend native build: `cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `docker build -t dootask/procurement:0.1.0 -f src/Dockerfile src`

## Guardrails
- Follow workspace `../UI_GUIDELINES.md` and `../LOCAL_DEV.md` strictly.
- Keep all user-facing text OEM white-label neutral (no hardcoded host brand names).
- Ensure all SQLite migrations remain idempotent (`CREATE TABLE IF NOT EXISTS` + `PRAGMA table_info` + `ALTER TABLE ADD COLUMN`); never pass `--delete-data` when upgrading/reinstalling locally.
- Wrap all local AppStore upload / install / container recreate / nginx reload / Playwright runs with `flock /tmp/dootask-local-deploy.lock`.
- Never run `./cmd` in `../../dootask` or `git push` / tag without explicit user confirmation.
