# FAQ & AI Governance Boundaries

## Q1: Why does re-submitting the same source version not double-count quantities?
The system deduplicates by `(source_system, external_id, source_version)`. Re-submitting the same key with the same payload idempotently returns the original record without modifying balances. Submitting the same key with a different payload returns HTTP 409 and queues a conflict record for manual resolution.

## Q2: What do yellow "Incomplete / Conflict" warnings in trace results mean?
They highlight lots lacking upstream vouchers, serials flagged `missing_review`, or unresolved source conflicts so reviewers know which branches have incomplete provenance before making quality decisions.

## Q3: Can rework loops cause infinite traversal?
No. Only edges explicitly marked `is_rework = true` may point back to an ancestor lot. Traversal tracks visited nodes and enforces `max_depth`, labeling cyclic rework edges with `cycle_detected: true` without re-expanding visited nodes.

## Q4: What may AI do and what is strictly prohibited?
- **Allowed**: Read-only upstream/downstream queries, conservation verification, conflict inspection, and creating "potentially affected" sandbox recall drafts with evidence citations.
- **Prohibited**: AI must NEVER autonomously quarantine, release, or scrap lots, approve formal recalls, or send customer notifications. All high-consequence actions require human review and confirmation in the UI by authorized quality leads.
