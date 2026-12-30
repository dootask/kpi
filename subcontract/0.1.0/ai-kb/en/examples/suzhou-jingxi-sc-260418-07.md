# Reproducible Example: Suzhou Jingxi SC-260418-07 (1,000 Aluminum Brackets)

## Context
- **Vendor**: Suzhou Jingxi (`VND-SZ-01`)
- **Order No.**: `SC-260418-07`
- **Part & Quantity**: Aluminum Bracket (`P-BRKT-6061`), `1,000 PCS`
- **Controlled Drawing**: `DWG-BRKT-2.3` (revised `V2.2 -> V2.3` via `CR-260419-01`, vendor re-confirmed, watermark enabled)
- **Promised Date**: `2026-04-25`

## Two-Carton Shipment & Receiving Breakdown
1. **Box 1 `BOX-260422-01` (Shipped 600 PCS)**:
   - Booked as `590 OK`, `8 NG` (hole chamfer burrs), `2 Short` (`590 + 8 + 2 + 0 pending = 600`; original shipped `600` remains immutable).
   - Opens receipt exception `REC-260423-01` (`shortage`) and quality disposition `QF-260423-01` (`rework`, due `2026-04-28`).
   - Re-submitting `BOX-260422-01` with identical quantities replays `REC-260423-01` idempotently without double-booking.
2. **Box 2 `BOX-260424-02` (Shipped 400 PCS)**:
   - In transit (`pending_qty = 400`).
3. **Order Totals Conservation**:
   - `Ordered 1,000 = Shipped 1,000 (600 + 400) + Remaining 0`
   - `Shipped 1,000 = OK 590 + NG 8 + Short 2 + Pending 400`

## Scorecard Denominator Verification
- Suzhou Jingxi has exactly **10 closed orders** (9 on-time -> `90.0%` on-time rate).
- Active orders (`SC-260418-07`, `SC-260422-18`) do not enter the denominator until closed.
