# Warranty Service (`warranty`)

Full-stack product warranty management workspace built with **MoonBit 1.0 Native**, **SQLite (WAL)**, and **React 19 + Vite + Tailwind CSS v4**.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Warranty Service (`warranty`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Capabilities
- **Version-Frozen Policies**: Policies freeze on effective date; new versions supersede future checks without retroactively mutating historical eligibility snapshots.
- **Eligibility Verification**: Structured verification of serial number, purchase date, sales proof, exclusion clauses, and 90-day repeat fault window (`in_warranty`, `pending_proof`, `out_of_warranty`).
- **Authorization Quota Conservation**: Strictly enforces `approved = used + cancelled + remaining` on both visit/part quantities and approved amounts.
- **Repair Actions & Revisions**: Atomic authorization consumption, repair revisions preserving prior versions, old part recovery tracking, and mandatory test result or explicit waiver reason.
- **One-to-One Replacement Lineage**: Binds old and new serial numbers bi-directionally with strict uniqueness enforcement.
- **Customer Confirmation Closure Gate**: Claims cannot be closed without verified customer confirmation and a passed/waived test result (or replacement).
- **Fixed-Denominator Analytics**: Claim rate, first-time fix rate, average resolution hours, repeat fault rate, policy cost, and supplier/batch trends calculated strictly against closed claims.
- **Governance**: Idempotency keys (`409` on payload mismatch), local outbox with retry, append-only audit trail, re-authorized attachments (<=20 MB, SHA-256 deduplication), regional/export permission scoping, and read-only AI brief generation.
