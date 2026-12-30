# Shop Floor

A focused production shop floor reporting workspace designed for planners, team leads, operators, and quality inspectors to replace paper process travelers.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Shop Floor Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Highlights

- **Versioned Serial Routing & Lot Splitting**: Maintain product routes, stations, standard cycle times, and shifts. Releasing a work order freezes its route version and generates scannable lot QR codes; urgent splits preserve parent-child lineage.
- **Glove-Friendly Barcode Scanning & Reporting**: Large-target numeric keypad for Good / Hold / Scrap / Material reporting, one-tap start/pause with downtime categorization, and idempotent scan guards preventing duplicate production.
- **Strict Quantity Conservation & Terminal Output**: Enforces `received + rework_in = wip + good_retained + good_transferred + hold + scrap + rework_out` on every operation. Output counts only terminal net good units; Rolled First-Pass Yield (FPY) strictly excludes reworked items.
- **Quality Dispositions & Rework Sub-Lots**: Inspect held items to release, scrap, or spawn an independent rework sub-lot returning to any target step with full genealogy.
- **Downstream-Guarded Red-Ink Reversals**: Misreported entries can be reversed with mandatory audit reasons while automatically blocking reversals or deletions once downstream operations have received transferred units.
- **Offline Per-Operator Sync Isolation**: Unsynced records on shared workstations remain isolated by operator ID and operation version snapshot, never auto-releasing the next step.
- **A4 Process Travelers & Read-Only Display Boards**: Print A4 travelers with QR labels, export UTF-8 BOM CSVs (shift reports & inventory completion suggestions), and share or embed (`?embed=1`) sanitized station WIP boards hiding employee and customer names.
