---
id: newsletter-menu-map-roles
locale: en
feature: role-navigation
related_tools:
  - listSubscribers
  - getNewsletterCampaign
  - getNewsletterMetrics
last_verified: "2026-12-29"
---

# Navigation Menu & Role Separation Map

## Role Prerequisites
The workspace enforces least privilege and separation of duties; system configuration privileges do not implicitly grant bulk email dispatch or secret readback.

## Primary Navigation & Ownership
1. **Subscribers** (Marketing Editor / List Admin): Masked subscriber table, consent generations and proof timeline, quarantined CSV imports, versioned segment preview, and public subscribe link/embed modal.
2. **Campaigns** (Marketing Editor / Independent Reviewer): Dual-format HTML+Text editor, variable fallback preview, EML export, review submission, and independent approval (authors cannot self-approve).
3. **Send Queue** (Ops / Reviewer): Frozen scheduled queue, local queue dispatch, pause/resume/cancel controls, and guarded manual retry for `uncertain` deliveries.
4. **Suppressions** (List Admin / Ops): Workspace-priority suppression registry, manual additions, and DSN bounce import by `Message-ID`.
5. **Channels & Reports** (Ops / Read-only Metrics): Sender identity SPF/DKIM/DMARC hints, write-only SMTP channel setup & testing, Local Simulated Inbox, honest metrics breakdown, and audit log.

## Steps & Example
- AI read-only audit flow: call `listSubscribers` to summarize consent statuses, then `getNewsletterCampaign` and `getNewsletterMetrics` to review separated metrics.

## Failure Recovery
- HTTP 403 `self_review_forbidden`: assign an independent reviewer distinct from the campaign author.
- HTTP 403 `ai_forbidden`: perform the high-impact action directly as an authorized human in the workspace UI.

## Prohibited Actions & Redacted Counter-Example
- **Never** expose SMTP passwords, callback signing secrets, or unmasked bulk email lists to AI or unauthorized roles.
- **Counter-example**: `{"password": "plain-smtp-password"}` — credentials are write-only and must never appear in responses or logs.
