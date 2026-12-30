---
id: catalog-product-roles.menu-map
title: Product Catalog PIM Navigation and Role Permission Matrix
type: menu-map
feature: catalog
locale: en
related_tools: [getMe, listProducts, getDashboard]
last_verified: "0.1.0"
---

# Product Catalog PIM Navigation and Role Permission Matrix

## Role Prerequisites
User identities are inherited from the workspace directory; all list views, counts, exports, and AI queries enforce identical server-side workspace, domain, and role scope checks.

## Primary Navigation
1. **Products**: Browse SPU/SKU catalog, filter by category/status/missing-data/keyword, open the right detail drawer (Basics, Variants, Locales, Media, Revisions & Shares), create drafts, or run CSV batch imports.
2. **Missing Data**: View channel-level completeness gaps and media license blockers pinpointing exact SKUs, locales, or primary images, with optional task escalation.
3. **Channel Publishing**: Manage versioned channel rules, preview and generate CSV/JSON/ZIP distribution packages, record platform receipts, and govern public share links.
4. **Attributes & Templates**: Manage cycle-safe categories, versioned attribute definitions, category attribute bindings, CSV templates, and duplicate product candidates.

## Role Matrix & Sensitive Field Controls
- **Editor**: Create/edit drafts, generate SKU variants, assign media, submit revisions.
- **Translator**: Maintain localized copy and SKU attribute translations.
- **Reviewer**: Independently approve or return revisions submitted by others and publish frozen revisions.
- **Exporter**: Build channel exports, record platform receipts, create/revoke public shares.
- **Admin**: Govern categories, attribute versions, channel rule publication, archiving, and audit logs.
- **Sensitive Data Masking**: `internal_cost_cents`, `procurement_note`, and unpublished drafts are hidden from unauthorized viewers, public projections, and AI tools.

## Prohibited Actions & Anti-Examples
- **Do not** expect host global search to index unpublished catalog drafts; this plugin intentionally does not register the host global search protocol.
- **Anti-example**: Never share internal `/api/files/{id}/download` URLs externally; create a time-limited public product projection share instead.
