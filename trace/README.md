# Batch Traceability (`trace`)

End-to-end lot and serial genealogy workbench for manufacturing and quality teams. Track every material batch from incoming supplier receipt through subcontract processing, splitting, merging, multi-input assembly, rework, packaging serial binding, and customer shipment — with reproducible point-in-time snapshots and recall impact drills.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Batch Traceability (`trace`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Highlights

- **Immutable Lot Ledger & Quantity Conservation**: Every creation, split, merge, consumption, transformation, shipment, return, and scrap appends an immutable ledger event. Strict balance conservation (`opening + received + produced + returned = consumed + shipped + scrapped + closing`) is enforced at configured unit precision.
- **Bidirectional Genealogy & Safe Rework Cycles**: Trace downstream to affected WIP, finished goods, serials, and customer orders, or trace upstream to source materials and vendors. Non-rework cycles are rejected on write; explicit rework edges are marked and traversed safely with depth limits and pagination.
- **Point-in-Time Reproducible Snapshots**: Freeze upstream/downstream lineage as of any UTC cutoff timestamp (`as_of`) with a cryptographic SHA-256 digest so audit reports always reproduce identical counts regardless of subsequent warehouse movements.
- **Recall Impact Sandbox & Approval Gate**: Run sandbox recall drills to inspect affected lots, shipped serials, customer orders, evidence chains, and notification drafts. Formal quarantine and recall approval require authorized quality leads.
- **Source Deduplication & Conflict Queue**: Deduplicate cross-system references by `(source_system, external_id, source_version)` without double-accounting. Conflicting payloads are queued for review and flagged with incomplete/conflict warnings instead of silently overwriting history.
- **Enterprise-Ready**: UTF-8 BOM CSV import preview with row-level error downloads, formula-injection-safe CSV exports with timezone/caliber headers, magic-byte validated evidence attachments (20 MB limit), role-based scope isolation, and bilingual Chinese/English UI.
