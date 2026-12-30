---
id: returns-faq-common-en
locale: en
feature: returns-faq
related_tools:
  - checkEligibility
  - previewRefund
  - getRmaTimeline
last_verified: "2026-12-29"
---

# Frequently Asked Questions & Exception Recovery

## Q1: Does RMA status "Pending Refund" or "Completed" mean funds were automatically transferred?
**No.** The workspace tracks physical reverse fulfillment and post-inspection manual refund receipts. Actual money movement occurs in your external payment or bank channel, and Finance records the unique receipt reference to close the RMA.

## Q2: How are free gifts and bundles handled?
- Policies with **Require Gift Return** flag gift lines so support verifies gift items accompany the main return; standalone gift returns require an audited exception override.
- Bundles set to `all_or_nothing` require returning the full set unless overridden; channels configured as `partial_allowed` permit partial bundle returns.

## Q3: How should warehouse handle wrong items or missing pieces?
Record the missing or wrong-item counts and assign a **Quarantine Bin** during blind inspection. The system automatically moves the RMA to `disputed`, blocking payout until QC adjudicates the final approved quantity or rejects with proof.

## Q4: Why is full refund blocked when 1 of 2 parcels has arrived?
To prevent financial loss if the second parcel is empty or damaged, full refund (`scope="full"`) is strictly rejected (`409 PARCEL_INCOMPLETE`) until all expected parcels are received and inspected. Use `inspected_only` to issue a partial refund for already-passed units.

## Q5: Why are duplicate receipt numbers or refund-after-exchange blocked?
- `receipt_no` is globally unique (`409 DUPLICATE_REFUND_RECEIPT`) to stop double booking.
- Each RMA line enforces a single-remedy lock (`remedy_locked_mode`) returning `409 DOUBLE_REMEDY_FORBIDDEN` if anyone attempts both a replacement shipment and a refund on the same line.
