# Business Rules, Quantity Conservation & Scorecard Policy

## 1. State Machine & Optimistic Locking
- Main lifecycle: `draft -> invited -> confirmed -> in_progress -> partially_received -> received -> closed`.
- Orders can enter `on_hold` (reason required) or `cancelled` (reason required, blocked once OK quantity is booked).
- Write endpoints enforce optimistic `version` checks and `Idempotency-Key` protection (same payload replays original result; mismatched payload returns `409`).

## 2. Quantity Conservation Invariants
Every order line strictly preserves two conservation equations at all times:
- `ordered_qty = sum(shipped_qty) + remaining_qty`
- `shipped_qty = received_ok + received_ng + short_qty + pending_qty`

### Receiving Exception Rules
- **Shortage**: Shortfalls are recorded in `short_qty` with an open `shortage` exception while `shipped_qty` stays immutable.
- **Overage**: Counts exceeding `shipped_qty` record the surplus in `over_qty` and open an `overage` exception without altering `shipped_qty`.
- **Box Uniqueness**: `(sub_order_id, box_no)` is locked transactionally. Identical retries replay idempotently; differing quantities return `409`.

## 3. Controlled Drawings & Re-Confirmation
- Drawings cannot be silently overwritten after confirmation.
- Issuing a drawing change request flags `pending_reconfirm = true`, locking new shipments and closure until the vendor explicitly re-confirms the new revision.

## 4. Restricted Vendor Grants & Isolation
- External portal tokens are stored strictly as SHA-256 hashes; plaintext tokens are shown once at creation.
- Missing, expired, and revoked tokens all return the identical `404` not-found response.
- Vendor contacts and portal links never see internal price notes or other vendors' orders.

## 5. Closed-Order Scorecard Denominator
- On-time delivery, pass rate, shortage rate, and average response time are aggregated strictly over `status = 'closed'` orders so open jobs never dilute metrics.
