---
id: newsletter-howto-queue-and-recovery
locale: en
feature: queue-and-recovery
related_tools:
  - getNewsletterCampaign
last_verified: "2026-12-29"
---

# Delivery Queue, Pause/Cancel & Post-DATA Timeout Recovery

## Role Prerequisites
- AI assistants may only read campaign status, timezone, and frozen baseline via `getNewsletterCampaign`. **AI is strictly forbidden from calling schedule, test send, dispatch, or uncertain retry endpoints.**
- Scheduling, pausing, cancelling, and manual `uncertain` retries require authorized human operators in the UI.

## Steps
1. Call `getNewsletterCampaign` to verify independent reviewer approval (reviewer differs from author).
2. An operator confirms IANA timezone, per-minute rate limit, and irreversible consequences in the UI to freeze the version and eligible snapshot.
3. Immediately before each SMTP submission, the worker re-checks subscriber consent generation, unsubscribe status, and workspace suppressions.
4. Queue controls:
   - **Pause**: Halts only unstarted queued items.
   - **Resume**: Re-validates eligibility for all remaining queued items.
   - **Cancel**: Cancels unstarted items while keeping already-submitted items separate in metrics.

## Expected Result & Timeout Recovery
- If an SMTP connection drops or times out after the `DATA` terminator, the delivery enters `uncertain`.
- Server restart recovery **never auto-resends `uncertain` deliveries**, preventing silent duplicate emails.
- After inspecting relay logs, an operator may manually retry via UI only by explicitly acknowledging duplicate-delivery risk and recording a reason.

## Failure Recovery
- 4xx soft failures use bounded retry backoff; 5xx permanent failures mark the delivery failed and add a workspace `hard_bounce` suppression.

## Prohibited Actions & Redacted Counter-Example
- **Never** let AI trigger sends or bypass duplicate-risk confirmation on `uncertain` items.
- **Counter-example**: Never report `uncertain` or SMTP 250 items as "confirmed delivered to inbox".
