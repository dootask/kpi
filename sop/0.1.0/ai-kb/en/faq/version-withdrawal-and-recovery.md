---
id: sop-faq-withdrawal-recovery-en
locale: en
feature: version-withdrawal-and-recovery
related_tools:
  - getSopRun
  - getSopMetrics
last_verified: 2026-12-29
---

# FAQ: Emergency Withdrawal, Post-Completion Amendments, Offline Cache & Metrics

## Role Prerequisites
- Emergency version withdrawal requires `version_publisher`. Read run states and metrics using `getSopRun` and `getSopMetrics`.

## Frequently Asked Questions
1. **What happens during an emergency version withdrawal?**
   - Preview impacted active runs first, then confirm withdrawal. The version becomes `withdrawn` and active runs transition to `paused` while keeping their frozen `versionId` (never silently upgraded).
2. **How do we correct a note after a run is already completed?**
   - Original step values, photos, and sign-offs are immutable. Append a post-completion Amendment (`run_amendments`) specifying the reason, approver, and delta while leaving the original record auditable.
3. **Is offline draft data safe when switching accounts on a shared device?**
   - Draft keys are scoped by `(userId, runId, versionId)` so another account never sees a previous user's unsent cache; reconnect re-validates revocation and version status server-side.
4. **Do restarts duplicate scheduled runs? How is completion rate calculated?**
   - Schedules deduplicate via a unique database index on `(workspace_id, site_id, schedule_id, schedule_occurrence)`.
   - `getSopMetrics` computes completion rate as `completed / dueNonCancelled` (e.g., 4/5 = 80%) and reports `cancelledSeparate` separately.

## Example Input & Expected Output
- **Input**: `getSopMetrics()`.
- **Expected**: Returns `execution.dueNonCancelled = 5`, `execution.completed = 4`, `execution.completionRatePct = 80`, `execution.cancelledSeparate = 1`, and per-version ack coverage.

## Failure Recovery
- Never edit SQLite directly to alter completed steps or erase withdrawals; use Amendments or launch a new run on an effective version.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Resuming a run on a withdrawn version; deleting failed or aborted runs to inflate completion metrics.
- **Counterexample**: Cancelled runs due to a mall power outage are reported in `cancelledSeparate` rather than altering the completion denominator.
