---
id: catalog-publish-and-export.howto
title: Independent Review, Frozen Revisions, Channel Exports, and Platform Receipts
type: howto
feature: catalog
locale: en
related_tools: [previewChannelExport, listProductRevisions, getChannelExport]
last_verified: "0.1.0"
---

# Independent Review, Frozen Revisions, Channel Exports, and Platform Receipts

## Role Prerequisites
- Submit: Editor.
- Independent Review: Reviewer (**authors cannot review their own revisions**).
- Export & Receipts: Exporter or Admin.

## Steps
1. **Submit & Review**: Submit the current draft for review; an independent reviewer inspects changes and approves or returns the revision.
2. **Publish Frozen Snapshot**: Publishing freezes SKUs, locales, and media SHA-256 manifests immutably and marks prior published revisions as `superseded`.
3. **Preview Export**: Call `previewChannelExport` to confirm zero validation or license blockers.
4. **Build Package & Record Receipt**: Export CSV/JSON/ZIP in the UI. A `ready` package awaits manual platform receipt recording (`accepted`, `partial`, or `rejected`); rejected SKUs can be selectively re-exported once fixed.

## Input Example
```json
{
  "product_id": "prd_mug_002",
  "channel_code": "SELF_MALL",
  "format": "zip"
}
```

## Expected Outcome
Previously exported JSON/ZIP packages remain unchanged even after new draft edits are saved; new edits must go through a new revision and independent review.

## Failure Recovery
Interrupted export jobs resume automatically from persistent checkpoints on restart without creating duplicate files. Fix any reported validation blockers before re-running export.

## Prohibited Actions & Anti-Examples
- **AI must never** approve reviews, publish revisions, trigger channel exports, record receipts, archive products, or create/revoke public shares.
- **Anti-example**: Do not report a `ready` export package as "live on marketplace" before a platform receipt is recorded.
