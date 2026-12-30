---
id: cs-howto-handoff-success-plan
locale: en
feature: success-plans
related_tools:
  - createCsCustomerDraft
  - createSuccessPlanDraft
  - previewImport
last_verified: 2026-12-29
---

# Post-Sale Handoff, CSV Import, and Success Plan Milestones

## Target Roles
- CSM (draft accounts, preview CSV imports, author plans, submit milestones), Independent Reviewer (verify milestones), CS Lead (activate accounts and approve handoffs).

## Procedure
1. **Onboard Account or Preview CSV Import**:
   - Call `createCsCustomerDraft` with account name, `source`, and `external_key` (enforcing idempotent uniqueness per source) plus service period and contract reference.
   - For bulk onboarding, call `previewImport` (`kind: "customers"`) first to inspect row-level errors before an authorized human commits the batch in the UI.
2. **Author Success Plan and Milestones**:
   - Call `createSuccessPlanDraft` with customer goals and milestones (e.g., "30 users adopt project collaboration", "Complete first monthly value review") including baseline, target, due date, and owners.
   - Activate the plan after owner review.
3. **Submit Evidence & Independent Verification**:
   - Submitting a milestone requires verifiable outcome evidence (`evidence_ref`). Linking a completed task alone without outcome evidence cannot pass verification.
   - The verifier must be a different person from the submitter. Extending a milestone preserves `original_due_on`.

## Input Example
- `createSuccessPlanDraft`: `{ "goal": "Core team live within 90 days", "template_version": "onboarding-v1", "milestones": [{ "key": "m_adopt", "title": "30 users active on collaboration", "baseline": "0 users", "target": "30 users", "due_on": "2027-02-15" }] }`

## Expected Outcome & Recovery
- Expected: Plan draft created with pending milestones. If evidence is insufficient, the reviewer returns the milestone to `working` with feedback.

## Forbidden Actions & Sanitized Counterexample
- Never verify a milestone without verifiable outcome evidence or allow AI to invoke `verifySuccessMilestone`.
- Sanitized example: Use fictitious names such as "Jinhe Commerce" and placeholder reference `CTR-JH-2026-01`.
