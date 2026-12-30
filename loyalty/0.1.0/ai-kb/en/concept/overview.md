# Customer Loyalty Overview

The Customer Loyalty workspace enables store and omnichannel operations teams to govern immutable point ledgers, membership tier cycles, coupon inventory and atomic redemptions, manual adjustment approvals, anti-fraud freezes, and customer consent records.

## Scope & Boundaries

- **Included**: Version-frozen tier and point rules, append-only point ledgers with strict balance conservation, idempotent order earning and refund reversals, atomic coupon redemption and revocation, approval-gated manual adjustments, anti-fraud flagging/freezing, consent governance, idempotent expiry settlement, and fixed-denominator liability reporting.
- **Excluded**: CRM customer master data, POS checkout/payment processing, marketing broadcast campaigns, and general ledger accounting. External orders are referenced via `(source_system, source_id, version)` without reading other applications' private databases.

## Role-Based Access

- **Loyalty Administrator**: Manages frozen rule publishing, role bindings, unmasked export grants, and full audit trails.
- **Loyalty Operator**: Searches authorized members by member number or phone last 4 digits, previews/posts earn events, manages coupons, executes redemptions, and submits adjustment requests.
- **Loyalty Approver**: Approves or rejects manual point adjustments, authorizes coupon revocations, and reviews or clears fraud freezes.
- **Read-Only Auditor**: Inspects masked ledgers, fixed-denominator liability reports, outbox logs, and append-only audit timelines.
