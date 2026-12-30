---
id: delivery-concept-overview-en
locale: en
feature: delivery-core
related_tools:
  - getMe
  - getDashboard
  - listMyStops
  - getPodStatus
  - listUnclearedReturns
last_verified: "2026-12-29"
---

# Proof of Delivery Core Concepts, Conservation & Roles

Proof of Delivery manages outbound fulfillment from warehouse loading to customer sign-off, exception adjudication, warehouse return clearance, and tamper-evident electronic PODs.

## 1. Strict Quantity Conservation & Route Closure Gate
Every delivery line and route enforces the conservation invariant on the server:
- **Formula**: `Dispatched = Net Signed + Returned + In Transit/Redelivery + Pending Loss + Settled Loss`
- **Example**: 10 units dispatched -> 7 accepted, 2 rejected (damaged carton awaiting return handoff), 1 short-shipped (awaiting loss adjudication).
- **Closure Gate**: Closing the route (`409 ROUTE_UNCLEARED`) is strictly blocked until every stop is completed, all 2 rejected units are scanned back into the warehouse, and the 1 missing unit is adjudicated.

## 2. Role Isolation & Guardrails
- **Driver**: Sees only stops assigned to themselves; performs load scanning, arrival check-in, item counting, evidence photos, and signature capture.
- **Dispatcher**: Creates/clones routes, imports CSV orders, reorders stops, reassigns drivers (incrementing `dispatch_version`), schedules redeliveries, and closes cleared routes.
- **Clerk**: Scans return handoffs, adjudicates shortage/damage losses, appends dispute amendments while preserving original PODs, and exports returns CSV.
- **Single-Stop Isolation**: `getPodStatus`, printed receipts, and customer portals strictly show the target stop and never expose sibling stops on the same route.
- **No Unattributed Proxy Signing**: Non-recipient signatures must explicitly declare the proxy relationship and authorization reason.
- **AI Scope**: AI assistants may only read status, inspect uncleared returns, and draft routes (`draftRoute`); final operational mutations require human review in the UI.
