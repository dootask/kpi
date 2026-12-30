---
id: transfer-and-conservation-en
locale: en
feature: transfers
related_tools:
  - getCashMetrics
  - listCashTransfers
last_verified: 2027-02-01
---

# In-Transit Cash Transfers & Conservation Invariant

## Role Prerequisites
- Senders (cashiers/custodians) create and dispatch transfers; distinct receivers (store safe or treasury custodians) verify and receive cash.
- Use `getCashMetrics` and `listCashTransfers` to inspect per-currency on-hand and in-transit balances.

## Conservation Invariant
Every dispatched transfer strictly obeys:
`sent = received + returned + loss + outstanding`, with `outstanding >= 0`.

## Steps
1. **Same-Currency Creation & Dispatch**: Select source and destination locations sharing the same currency (e.g., `SZ01-A` to `SZ01-SAFE`). Sending deducts source balance and moves funds into in-transit without increasing destination balance prematurely.
2. **Full or Partial Receipt**: Receiving 480.00 out of 500.00 credits destination by 480.00 and leaves 20.00 in transit rather than forcing full settlement.
3. **Return or Independent Loss Review**: Return remaining 20.00 to source (conserving total physical cash across locations) or route to independent loss review.

## Recovery & Prohibited Actions
- Concurrent double-receive attempts are blocked via optimistic locking (`expected_version`, HTTP 409 `VERSION_CONFLICT`).
- Cross-currency transfers or netting (e.g., CNY to USD) are rejected (422 `CROSS_CURRENCY_NETTING_FORBIDDEN`).
- Never count in-transit cash at both locations simultaneously.
