---
id: sop-howto-role-acknowledgement-en
locale: en
feature: role-acknowledgement
related_tools:
  - listPendingSopAcks
last_verified: 2026-12-29
---

# Role Authorization, Version Acknowledgement, and Backup Coverage

## Role Prerequisites
- Site role assignments are managed by `sop_admin` or `procedure_owner` with explicit site, role, and validity window.
- Version acknowledgements must be confirmed **personally** by the assigned operator; call `listPendingSopAcks` to inspect pending items.

## Steps
1. When a major-change SOP version is published (such as `SOP-KD-001` v2 extending sanitization from 3 to 5 minutes), acknowledgement requirements are automatically generated for every active operator in affected site roles.
2. Operators call `listPendingSopAcks` to inspect pending versions, diff summaries, and due dates.
3. Each operator reviews the diff and personally signs in the UI; the signature binds the exact `versionId` and `contentDigest`.
4. For backup coverage (e.g., Ma Chen covering `morning_baker`), an administrator must grant an active delegate role assignment first, and the backup operator must personally acknowledge the exact version before starting or accepting a handoff.

## Example Input & Expected Output
- **Input**: Operator calls `listPendingSopAcks(scope="mine", status="pending")`.
- **Expected**: Returns the pending requirement for `SOP-KD-001 v2` with major-change summary and due timestamp.

## Failure Recovery
- `422 START_GATE_BLOCKED`: Inspect `blockingItems` to see which role is unstaffed or unacknowledged, complete role assignment or personal sign-off, then retry starting the run.
- `403 Forbidden`: Delegated signing was attempted; the assigned user must confirm under their own account.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Clicking acknowledge on behalf of another staff member; letting AI sign versions; equating acknowledgement with actual execution.
- **Counterexample**: Store manager Chen Lu attempting to sign v2 for Gu Ning is rejected with `403`, and the v2 run stays blocked until Gu Ning personally confirms.
