---
id: commission-faq-common-en
locale: en
feature: commission-faq
related_tools:
  - getMyEarnings
  - explainEarning
  - listSettlementIssues
last_verified: "2026-12-29"
---

# Frequently Asked Questions

## Q1: How are cross-period refunds clawed back?
Cross-period refunds never mutate a previously locked statement. Instead, the engine reads the **frozen plan snapshot** from the original earning entry, recomputes what the original period should have earned on the reduced net base, subtracts prior net earnings, and records the negative clawback delta in the refund period. Total clawback is strictly capped so it never exceeds original cumulative earned commission. Bank/payment processing fees (e.g., 3 RMB fee on a 1,000 RMB collection) are not treated as sales refunds.

## Q2: Can a duplicate refund source number claw back commission twice?
No. Every receipt and refund requires a globally unique `source_no`. Resubmitting via API returns `409 Conflict`, and re-importing via CSV skips the duplicate row without creating a second clawback.

## Q3: Does editing a commission plan alter previously locked statements?
Never. Financial locking sets `is_locked = 1` and freezes each earning entry's plan snapshot. Subsequent plan changes or period recalculations skip locked statements completely.

## Q4: What happens if clawbacks exceed new commissions in a period?
When **Carry Forward Negative** is enabled on the plan, the current period's net payable floors at `0.00` and the negative balance carries forward into the next period's statement.
