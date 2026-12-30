# Product Catalog PIM

A structured Product Information Management (PIM) workspace for product operations, catalog editors, translators, reviewers, and channel distribution teams. Replace scattered per-channel product spreadsheets with a single governed catalog.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Product Catalog PIM Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Categories & Attribute Schemas**: Hierarchical category tree with cycle protection, typed attributes (text, number, decimal, boolean, date, enum, reference) with units, constraint versions, and conditional required rules.
- **SPU / SKU & Variant Matrix**: Separate SPU and SKU models with stable SKU codes, Cartesian product preview, excluded combinations, leading-zero preservation (barcodes and internal style codes), and partial unique active barcode enforcement.
- **Multi-Locale & Media**: Independent locale drafts (e.g., `zh-CN` baseline + `en-US`) with honest fallback preview that never inflates target locale completeness; safe HTML sanitization; ordered primary/detail/manual media with local uploads or licensed external asset references.
- **Versioned Channel Rules & Exact Completeness**: Per-channel required fields, title limits, locale/media constraints, and finite field mappings. Completeness equals satisfied applicable required items divided by all applicable required items—pinpointing exact missing SKUs, locales, or images.
- **Independent Review & Frozen Revisions**: Strict workflow (`draft → in_review → approved → published`) with author/reviewer separation. Publishing freezes SKU data, locales, and media manifests; subsequent edits require a new revision.
- **Streaming Channel Exports & Receipts**: Local streaming CSV (formula-injection safe, leading-zero preserved), JSON, and image ZIP bundles with resumable jobs, license re-validation, and manual platform acceptance/rejection receipts.
- **Controlled Public Product Projection**: Share only published revisions with explicit field projections, expiry, instant revocation, and share-scoped media serving—hiding internal costs, drafts, and procurement notes.

## Boundaries

- Manages product content, completeness, and channel distribution snapshots.
- Reference prices are informational content fields only and do not represent live orders, tax calculation, quotes, or inventory stock.
