---
id: risk-faq-acceptance-expiry-en
locale: en
feature: acceptance-expiry-recovery
related_tools:
  - listRiskAlerts
last_verified: 2026-12-29
---

# FAQ: Risk Acceptance Expiry, KRI Revisions, and Deduplicated Alerts

## Role Prerequisites
- Intended for risk administrators, authorized approvers, and business risk owners handling exceptions and recovery.

## Frequently Asked Questions
1. **Why does a 20-score risk still show 20 on the heatmap after acceptance?**
   - Risk acceptance records a time-boxed management tolerance decision (with approver, rationale, and expiry date) and **never lowers the inherent or residual score**. Heatmaps render a separate acceptance badge next to the score cell.
2. **What happens when a risk acceptance expires?**
   - Background sweeps and startup recovery automatically mark past-due acceptances as `expired` and create **exactly one** deduplicated review item without closing the risk, zeroing scores, or sending repeated notifications.
3. **Does re-importing the same KRI period create duplicate alerts?**
   - No. Observations deduplicate by `source_key`, revisions preserve history via `revision_no`, and each indicator maintains at most one active alert episode at a time.
4. **Why is closing a risk blocked while an alert is active?**
   - Check `listRiskAlerts` for `open` or `acknowledged` alerts (acknowledging does not recover the indicator). Risks can only close once alerts recover and all response actions pass independent verification.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Never edit SQLite directly to extend expiry dates or clear alerts; AI must not approve or revoke acceptances.
- **Counterexample**: Attempting to close `FX-001` while an active KRI alert remains open returns `422` with blocking item details.
