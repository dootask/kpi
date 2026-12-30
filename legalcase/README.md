# Legal Case (`legalcase`)

Enterprise legal and litigation case management workspace built with **MoonBit 1.0 Native** + **SQLite (WAL)** + **React 19 / Vite / Tailwind v4**.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Legal Case (`legalcase`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities
- **Intake & Conflict-of-Interest Screening**: Automatically scans all existing parties and entity identifiers on intake; hits freeze the matter in `conflict_hold` and redact internal strategy notes until resolved by compliance.
- **Matter Lifecycle & Team Scope**: Separates internal case numbers from court/arbitration external docket numbers, supports member offboarding without erasing historical audit snapshots, and enforces case-level and privilege-level access controls.
- **Statutory Deadline Engine**: Computes deadlines across `CN_STATUTORY`, `HK_STATUTORY`, `US_FEDERAL`, `WORKING_DAYS`, and `CALENDAR_DAYS` calendars, supports grace periods, pauses, mobile acknowledgment, optimistic-locked modifications preserving previous dates and reasons, and outbox overdue escalation.
- **Evidence Preservation & Document Versioning**: Preserves immutable evidence provenance and SHA-256 digests with duplicate-hash warnings, prevents automatic privilege downgrades, and locks issued legal documents so updates must be filed as correction revisions.
- **Scoped External Counsel Portals**: Generates short-lived links allowing external counsel to view authorized documents and upload filing receipts/opinions while strictly isolating internal strategy notes.
- **Mandatory Closing Checklist & Archive Package**: Blocks closure if deadlines remain open or final judgment/arbitral award/settlement documents are missing; generates a read-only closing package while permitting post-closure preservation events.
