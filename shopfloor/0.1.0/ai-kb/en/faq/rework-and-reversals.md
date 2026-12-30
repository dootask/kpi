---
id: shopfloor-faq-rework-reversals-en
locale: en
feature: shopfloor-recovery
related_tools:
  - getLotTrace
  - getWorkInProgress
  - listQualityDispositions
last_verified: "2026-12-29"
---

# FAQ: Reversal Guards, Offline Isolation & Display Privacy

## Q1: Why is red-ink reversal or deleting an upstream order blocked?
When good units have already been transferred and received downstream, the server returns `409 DOWNSTREAM_RECEIVED` to protect ledger integrity. Handle or reverse the downstream balance first before reversing upstream reports.

## Q2: How does offline reporting prevent conflicts on shared workstations?
- Offline sync records are strictly keyed to the originating operator ID and validated against the operation's version snapshot on reconnect.
- Offline sync NEVER automatically releases or hands off units to the next operation.
- Version drift or cross-operator sync attempts return `409` and are isolated in the **Offline Sync Conflicts** panel for manual review.

## Q3: Why are non-shop-floor QR codes rejected?
The scanner validates domain prefixes (`SF:LOT:` / `SF:TRF:`) and explicitly rejects queue tickets, cabinet labels, or rental codes so cross-app QR codes cannot accidentally post production.

## Q4: Counterexample — Does the public display board expose employee or customer names?
No. Read-only display boards (and `?embed=1` iframes) display only station codes, short work order codes, product codes, statuses, and quantities. Revoked or expired tokens immediately return a unified neutral invalid message.
