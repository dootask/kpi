---
id: delivery-faq-conflicts-en
locale: en
feature: delivery-exceptions
related_tools:
  - getPodStatus
  - listUnclearedReturns
last_verified: "2026-12-29"
---

# FAQ: Offline Conflicts, Rejections, Amendments & Privacy

## Q1: Can offline retries double-count signed or rejected quantities?
No. Each submission includes a client-generated `device_event_id`. The server enforces a unique key on `(stop_id, device_event_id)`: identical retries return the original POD idempotently without incrementing quantities; tampered payloads with the same key are rejected (`409`).

## Q2: What happens if a stale driver uploads after stop reassignment?
Every reassignment increments `dispatch_version` and updates the assigned driver. Any delayed upload from the previous driver or carrying an outdated `dispatch_version` is rejected with `409 Conflict` and never overwrites the new driver's POD.

## Q3: How are post-delivery customer quantity disputes corrected?
Original POD records are immutable. Clerks open the receipt in **PODs** and submit an **Add Amendment** record with justification. The original POD number and SHA-256 digest remain intact while an auditable `dispute_amendment` entry is appended.

## Q4: How do customer QR links and revocation work?
Time-limited tokens are stored as SHA-256 hashes only, mask recipient phone numbers, strip internal notes, never expose sibling stops, and require a verification code before signing. Once revoked, any public or embedded visit returns the unified neutral message indicating the link is invalid, expired, or revoked.
