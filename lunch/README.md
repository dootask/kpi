# Team Lunch

An all-in-one enterprise meal ordering, subsidy ledger, QR pickup verification, and vendor/employee settlement workspace. Replace ad-hoc group chat ordering and manual subsidy spreadsheets with a single structured workflow.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Team Lunch Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Multi-Campus Menu Scheduling**: Manage campuses, pickup points, meal slots (breakfast, lunch, dinner, cross-day supper), holiday exceptions, vendor rest days, weekly menu duplication, and CSV batch import/export.
- **Self-Service & Proxy Ordering**: Browse today's and next 7 days' menus with live countdown timers, allergen tags, customizable options, quick reorder, department/guest attribution, and real-time subtotal / subsidy / self-pay preview.
- **Atomic Concurrency & Hard Cutoffs**: Server-side cutoff enforcement, conditional atomic portion inventory (preventing overselling on the last portion), and rollback-safe order modifications.
- **Frozen Prep Snapshots & Vendor Projection**: Automatic or manual slot locking freezes vendor prep batches by pickup point and specification, with post-lock supplement/reduction adjustments, emergency halt batch refunds, and privacy-safe timed vendor projection links (`?embed=1`).
- **QR Pickup Verification**: Camera & barcode scanner verification with brief anti-duplicate lock, per-portion partial pickup, colleague delegation, and unclaimed slot closeout.
- **Integer-Cent Subsidy Ledger & Settlement**: Configurable daily or per-meal allowances (user > department > campus > global), exact original-split refunds on cancellation or halt, waste-rate analytics, printable meal stickers (with optional hidden names), and monthly CSV exports.
