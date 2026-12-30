---
id: sop-howto-author-version-en
locale: en
feature: author-version
related_tools:
  - createProcedureVersionDraft
  - validateProcedure
last_verified: 2026-12-29
---

# Authoring Steps, Branch Validation, and Major Version Releases

## Role Prerequisites
- Requires `procedure_owner` permission to create draft versions and edit steps.
- Submission, approval, and publication require human review in UI with strict author/reviewer separation.

## Steps
1. Call `createProcedureVersionDraft` to clone the latest version into a mutable draft (e.g., `SOP-KD-001` v2 with `changeLevel = major`).
2. Update steps (e.g., extending sanitization contact time from 3 to 5 minutes) via the step editor or CSV step import template, and define finite conditional edges (such as temperature outside 0–4℃ triggering the exception branch and pausing the run).
3. Call `validateProcedure` to verify DAG acyclicity, node reachability, and role assignment on every critical step.
4. Submit the validated draft in UI for an independent `version_publisher` to review the diff and publish.

## Example Input & Expected Output
- **Input**: `createProcedureVersionDraft` on `proc-kd-001` followed by `validateProcedure`.
- **Expected**: Returns `valid: true` with topological order, or structured errors (`CYCLE_DETECTED` with `cyclePath`, `CRITICAL_MISSING_ROLE`, `UNREACHABLE_STEP`).

## Failure Recovery
- `CYCLE_DETECTED`: Remove the back-edge shown in `cyclePath` and save again.
- `CRITICAL_MISSING_ROLE`: Assign a valid `roleKey` to every critical step before submitting.
- `409 ACTIVE_DRAFT_EXISTS`: Complete or delete the existing draft version first.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Self-approving one's own SOP draft; embedding executable code in edge conditions; delegating publish actions to AI.
- **Counterexample**: Saving an `A -> B -> A` dependency loop is rejected immediately with the exact cycle path.
