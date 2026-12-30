# Sample Management (`samples`)

Full-lifecycle sample management workbench built with **MoonBit 1.0 Native** + **SQLite WAL** + **React 19 / Vite / Tailwind v4**.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Sample Management (`samples`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Capabilities

- **Requests & Immutable Spec Revisions**: Track customer sampling requests and immutable technical revisions (`draft -> frozen -> superseded`) with SHA-256 content digests and change diffs.
- **Builds & Per-Unit Serialization**: Manage in-house and external factory build rounds; receipt inspection enforces `received = accepted + rejected`, generating unique physical unit codes strictly for accepted units (rejected items never enter borrowable stock).
- **Exclusive Custody Lock (`unit_claims`)**: Single-transaction locking prevents concurrent shipment and internal loan contention on the same physical unit.
- **Logistics vs. Confirmation Separation**: Carrier `delivered` events never auto-confirm physical receipt or technical acceptance. Manual customer feedback requires source evidence.
- **Explicit One-Time Customer Confirmation Links**: Disabled by default; high-entropy tokens stored strictly as SHA-256 digests, bound to frozen spec digests, idempotent on identical payload replay, `409` on payload mismatch, immediately revocable, with zero internal cost or cross-customer leakage.
- **Golden Samples, Loans & Conservation**: Only unconditionally accepted units qualify for golden sealing; unsealing requires independent dual approval. Damaged loan returns enter `quarantine` until independent disposition approval. All physical units conserve strictly across 10 mutually exclusive custody buckets.
- **Scope Boundary**: Explicit in-app filtering only; does **not** implement or register workspace global `search:` protocol.

## Demo Data

First startup seeds demo records for **Ningzhou Home Export (宁舟家居外贸)** including request `SP-2027-021` (Folding Storage Box for Northshore Demo Trading, Rev A/B, units `SP021-B-01/02/03`) and `SP-2027-024` (Portable Vacuum Tumbler). Set `SAMPLES_SKIP_SEED=true` to start empty.
