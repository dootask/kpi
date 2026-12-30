---
id: samples-howto-golden-loan-return
locale: en
feature: golden-loan-return
related_tools:
  - listSampleUnits
  - listGoldenSamples
  - sealGoldenSample
  - requestGoldenSampleUnseal
  - reviewGoldenSampleUnseal
  - borrowSampleUnits
  - returnSampleUnits
  - requestSampleDisposition
  - reviewSampleDisposition
last_verified: "2027-03-25"
---

# Golden Sealing, Dual-Approval Unseal & Internal Loan Quarantine

## Role Prerequisites
- Custodians and authorized staff seal golden samples, issue loans, process returns, and request dispositions.
- Independent approvers (strictly distinct from requesters—self-approval is forbidden) review golden unsealing (`reviewGoldenSampleUnseal`) and dispositions (`reviewSampleDisposition`).

## Steps
1. **Seal Golden Sample**: Requires an unconditional `accepted` confirmation matching the unit's exact `spec_version_id`, plus an `available` unit in `good` condition. Call `sealGoldenSample`. Sealed units cannot be loaned or shipped directly.
2. **Dual-Approval Unseal**: Custodian submits `requestGoldenSampleUnseal`; an independent approver finalizes via `reviewGoldenSampleUnseal`.
3. **Borrow & Per-Unit Return**: Call `borrowSampleUnits` to atomically lock units in `unit_claims`. On return, call `returnSampleUnits` per unit:
   - `good` -> `available`;
   - `damaged` / `consumed` / `lost` -> `quarantine` (cannot be borrowed again).
4. **Independent Disposition**: Submit `requestSampleDisposition` (`scrap`, `repair_release`, `customer_retain`, `loss`, `loss_recovery`) and have an independent approver run `reviewSampleDisposition`.

## Input Example
```json
{
  "items": [
    {
      "unit_id": "unit_sp021_b03",
      "condition_after": "damaged",
      "notes": "Corner board creased during studio shoot; moved to quarantine"
    }
  ]
}
```

## Expected Output & Recovery
- Damaged units move to `quarantine` and reject borrow attempts with `409 UNIT_IN_QUARANTINE` until independently approved for `scrap` or `repair_release`.

## Prohibited Actions & Anti-Example
- **Never** seal a golden sample using a conditional (`accepted_with_conditions`) confirmation or a confirmation from an older spec revision.
- **Never** bypass dual approval by mutating raw status fields.
