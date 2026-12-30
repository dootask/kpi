# Legal Case Concepts, State Machine & AI Boundaries

## Lifecycle & Invariants
- Matter lifecycle: `intake -> conflict_hold -> opened -> active -> pending_close -> closed`, with `stayed` and `reopened` transitions.
- Internal case numbers (e.g. `LC-2026-0088`) are maintained separately from external court/arbitration docket numbers.
- Automatic conflict screening freezes any conflicting intake in `conflict_hold`, redacting `strategyNotes` and blocking formal opening until compliance resolves (`cleared` or `waived`).

## Privilege & External Counsel Isolation
- Strict privilege order: `standard < confidential < work_product < attorney_client`. Downstream evidence, attachments, and document revisions never auto-downgrade below parent privilege.
- External counsel portals are short-lived, revocable, and strictly exclude internal strategy notes and non-shared documents.

## AI Guardrails
- AI is strictly limited to read-only inspection, statutory deadline preview calculations, evidence summaries, checklist verification, and reminder drafts.
- AI must NEVER render legal advice, remove privilege/confidentiality tags, waive conflicts, issue legal documents, or close cases.
