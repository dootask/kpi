# Changelog

## 0.1.0

- Initial release of Sample Management (`samples`) built on MoonBit 1.0 Native single-binary backend + SQLite WAL + React 19 SPA.
- Sampling requests and immutable technical spec revisions (`draft -> frozen -> superseded`) with SHA-256 content digests.
- Build rounds and receipt inspection (`received = accepted + rejected`), generating unique physical unit codes strictly for accepted units.
- Exclusive single-transaction `unit_claims` lock preventing concurrent shipment and internal loan contention on the same physical unit.
- Strict separation between carrier delivery tracking, customer physical receipt, and customer technical confirmation (manual entry requires source evidence).
- Explicit opt-in high-entropy one-time public confirmation links (digest-only storage, content-digest tamper guard, idempotent replay, 409 on payload mismatch, immediate revocation, zero internal cost leakage, C7 security headers, iframe embed support).
- Golden sample sealing (unconditional confirmation required) with independent dual-approval unsealing, internal loan returns routing damaged units into quarantine, independent disposition approvals, sample room inventory counts without auto-deletion, and mutually exclusive physical custody conservation buckets.
