---
id: newsletter-faq-unsubscribe-delivery-privacy
locale: en
feature: unsubscribe-delivery-privacy
related_tools:
  - getNewsletterMetrics
last_verified: "2026-12-29"
---

# FAQ: One-Click Unsubscribe, In-Flight Races, SMTP 250 & Tracking Privacy

## Role Prerequisites
Applicable to all members reviewing campaign reports or handling privacy requests alongside `getNewsletterMetrics`.

## Frequently Asked Questions
1. **Why does SMTP 250 record `submitted_to_relay` instead of `delivered`?**
   SMTP 250 only proves the upstream relay accepted the message, not inbox placement. Only verified signed delivery callbacks transition a delivery to `delivered`.
2. **What happens if a subscriber unsubscribes while a message is already in flight?**
   All subsequent queued items are immediately blocked. Any in-flight leased request records an honest `unsubscribed_in_flight` timeline event without falsely promising message recall.
3. **What happens when RFC 8058 one-click POST is replayed?**
   The endpoint requires no login or cookies, validates the dedicated unsubscribe token, succeeds idempotently, and stores only one effective unsubscribe event.
4. **Does privacy deletion remove suppression entries?**
   No. Privacy deletion erases personal email and name while retaining a minimal irreversible hash digest in `suppression_entries` so future imports cannot re-mail that person.
5. **Are open and click metrics reliable proof of human reading?**
   Tracking is disabled by default. Even when explicitly enabled with disclosure, privacy proxies and security scanners are flagged separately (`machine_prefetch_opens` / `machine_prefetch_clicks`) in `getNewsletterMetrics`.

## Failure Recovery
- Import external DSN bounce notices via the Suppressions tab matched by `Message-ID`.

## Prohibited Actions & Redacted Counter-Example
- **Never** count EML exports or absence of bounces as real delivery rate.
- **Counter-example**: `{"unsubscribe_token": "raw-secret-token"}` — never log or share raw public tokens in diagnostics or screenshots.
