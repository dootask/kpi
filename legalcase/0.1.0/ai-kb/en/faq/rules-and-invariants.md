# FAQ: Deadlines, Evidence Provenance, Revisions & Closing Gate

- **Statutory Calendar**: `CN_STATUTORY`, `HK_STATUTORY`, and `US_FEDERAL` roll weekend/public-holiday due dates forward to the next working day. Concurrent edits require `expectedVersion` (409 on stale version) and preserve `previousDueDate` and `changeReason`.
- **Duplicate Evidence Hashes**: `source` and `sha256Hash` are immutable. Duplicate SHA-256 digests raise `duplicateHashWarning` while preserving both distinct provenance records.
- **Issued Document Immutability**: Issued revisions cannot be edited or overwritten; subsequent edits must create a correction revision referencing the issued revision number.
- **Closing Checklist Gate**: Closing is blocked unless all deadlines are resolved, evidence is logged, an approved/issued judgment, arbitral award, or settlement exists, and retention/fee metadata are populated. Post-closure mutations are blocked except append-only preservation events and formal reopen.
