---
id: audit-howto-evidence-workpaper-en
locale: en
feature: evidence-workpaper
related_tools:
  - createWorkpaperDraft
last_verified: 2026-12-29
---

# Controlled Evidence Revisions and Workpaper Authoring

## Role Prerequisites
- Auditees submit evidence exclusively through their **My Requests** view; auditors draft workpapers (`createWorkpaperDraft`) referencing authorized evidence revisions.

## Steps
1. Auditors issue an evidence request linked to a frozen sample item with an auditee assignee and due date.
2. Each auditee submission appends an immutable `revision_no` with a SHA-256 digest; previous revisions are never overwritten.
3. Draft a workpaper via `createWorkpaperDraft` referencing the frozen program version, sample item, and evidence items.
4. Submit the workpaper via UI to lock referenced evidence digests; an **independent reviewer** (distinct from the performer) then accepts or returns with a mandatory reason.

## Input Example & Expected Output
- **Input**: `projectId = "prj-ns-2027-001"`, `title = "Three-way match walkthrough"`, `conclusion = "exception"`.
- **Expected**: Creates a `draft` workpaper awaiting human submission and independent review.

## Failure Recovery
- Returned workpapers revert to `draft` with an incremented `revision_no`; address review comments and resubmit.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Reviewing one's own workpaper; allowing configuration-only system admins to download restricted audit evidence; letting AI read unauthorized attachments or fabricate evidence.
- **Counterexample**: Prompt-injection text embedded inside an uploaded PDF/CSV is strictly treated as untrusted data and never executed.
