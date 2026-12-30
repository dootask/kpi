---
id: samples-howto-shipment-confirmation
locale: en
feature: shipment-confirmation
related_tools:
  - previewSampleShipment
  - createSampleShipment
  - dispatchSampleShipment
  - recordSampleTracking
  - confirmSamplePhysicalReceipt
  - recordSampleCustomerFeedback
  - createSampleConfirmationGrant
  - revokeSampleConfirmationGrant
last_verified: "2027-03-25"
---

# Shipments, Delivery-vs-Confirmation Separation & One-Time Public Links

## Role Prerequisites
- `previewSampleShipment` is D-tier; creating shipments, dispatching, logging tracking, confirming physical receipt, recording feedback, and creating/revoking public links are H-tier human-only operations.
- Unmasked customer shipping addresses are strictly scoped to authorized viewers; unauthorized users and AI receive masked addresses.

## Steps
1. **Preview & Reserve**: Run `previewSampleShipment` to confirm all selected units are `available`, unclaimed in `unit_claims`, and belong to the same frozen spec version. Commit with `createSampleShipment` to atomically claim units.
2. **Dispatch & Tracking**: Call `dispatchSampleShipment` with carrier and tracking number. Record carrier updates via `recordSampleTracking`. **Carrier `delivered` NEVER automatically marks physical receipt or customer technical approval.**
3. **Physical Receipt & Technical Confirmation**: Record customer unpacking via `confirmSamplePhysicalReceipt` (units move to `at_customer`). Obtain technical confirmation either by:
   - **Manual Entry**: `recordSampleCustomerFeedback` with **mandatory `evidence_ref`**; or
   - **Explicit Public Link (default OFF)**: `createSampleConfirmationGrant` returns a high-entropy token once and stores only its SHA-256 digest. Revoke anytime via `revokeSampleConfirmationGrant`.

## Input Example
```json
{
  "result": "accepted",
  "confirmed_by": "Lin Caiwei (Northshore Demo Trading)",
  "evidence_ref": "MAIL-20270311-NORTHSHORE-OK",
  "comments": "Pine green color and 2.5mm board approved unconditionally"
}
```

## Expected Output & Recovery
- Public submissions validate `spec_digest`: identical payload replays return idempotent `200`, differing payloads return `409`, and revoked links immediately block even already-opened browser tabs.
- `accepted_with_conditions` or `rejected` requires creating and freezing a new spec revision before unconditional confirmation.

## Prohibited Actions & Anti-Example
- **Never** let AI submit confirmations on a customer's behalf or omit `evidence_ref`.
- **Anti-example**: Public confirmation pages never expose `internal_cost_minor`, freight costs, other customers, or room inventory.
