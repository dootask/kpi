---
id: sop-howto-execute-and-handoff-en
locale: en
feature: execute-and-handoff
related_tools:
  - getSopRun
last_verified: 2026-12-29
---

# Step-by-Step Execution, Dual Sign-off, Exception Pause, and Shift Handoffs

## Role Prerequisites
- Executors must hold an active site/role assignment and have personally acknowledged the run's exact `versionId`.
- Dual sign-off requires two distinct principals; call `getSopRun` to inspect current step statuses, predecessor blockers, and `allowedActions`.

## Steps
1. Call `getSopRun` to check which steps are `available`.
2. On mobile or desktop, complete one step at a time with required measurements, notes, or evidence photos. Weak-network drafts stay local only—downstream step gates unlock strictly after server confirmation.
3. Out-of-range readings (e.g., cold storage `7℃` outside 0–4℃) automatically unlock the exception branch and pause the run. Complete exception remediation and record the recheck temperature (e.g., `3℃`); both measurements are preserved immutably.
4. Dual-signoff steps transition to `submitted` and require an independent reviewer with active live authorization; revoked reviewers are rejected server-side even from an already-open tab.
5. For shift changes, create a handoff with the pending step manifest; the incoming operator can accept only after valid role authorization and personal acknowledgement of the exact version.

## Example Input & Expected Output
- **Input**: `getSopRun(id="run-kd-v1-live")`.
- **Expected**: Returns v1 step runs, role snapshot, signoffs, deviations, handoffs, and allowed actions.

## Failure Recovery
- `409 VERSION_WITHDRAWN_PAUSED`: Version was withdrawn while offline; export draft data for authorized review instead of forcing completion.
- `422 HANDOFF_GATE_BLOCKED`: Grant delegate role authorization and have the incoming operator personally acknowledge the version.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Skipping critical steps, self-verifying dual sign-offs, bypassing exception pauses, or letting AI submit steps.
- **Counterexample**: After a 7℃ exception pause, trying to skip critical sanitization or complete via tampered client state is rejected by the server.
