# Bill of Materials (BOM)

An engineering and manufacturing Bill of Materials workspace designed for R&D, process, production, and cost engineers to manage multi-level product structures, unit conversions, scrap rules, alternative materials, and controlled version effectivity.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Bill of Materials (BOM) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Multi-Level EBOM / MBOM Structure**: Manage product structures by `(product, factory, effectivity window)` with hierarchy levels, reference designators, phantom assemblies, optional/mutually exclusive features, and EBOM-to-MBOM revision copying.
- **Exact Rational Explosion & Scrap Engine**: Store component quantities as exact fractions (`numerator / denominator`) with unit conversions, fixed scrap, percentage scrap, and tiered scrap rules. Explode 100+ sets reproducibly with full parent traceability and zero floating-point drift.
- **Automated BOM Validator**: Detect circular references, orphan nodes, unconvertible units, missing primary alternatives, zero quantities, mutex option conflicts, and overlapping effectivity windows with line-level diagnostics and error CSV downloads.
- **Parallel Review & Frozen Effectivity**: Route draft revisions through parallel Quality, Manufacturing, and Cost sign-offs. Activating a revision atomically validates date windows, freezes an immutable snapshot, and marks previous versions read-only.
- **Where-Used & Impact Analysis**: Trace any component upward to all parent BOMs, inspect affected production work orders, and compare cost impacts (cost columns are strictly visible only to authorized roles).
- **CSV Import / Export & Attachments**: UTF-8 BOM CSV import preview with source-key deduplication, formula-injection-safe exports, and magic-byte validated engineering drawing/spec attachments.
