---
id: planogram-howto-issue-and-reverify
locale: en
feature: remediation-and-verify
related_tools:
  - listDisplayVisits
last_verified: 2026-12-29
---

# Remediation, Exemption Approvals, and Independent Verification

## Role Prerequisites
- Store Staff / Manager: Submit remediation photos and exemption requests.
- Regional Supervisor: Review visits and independently verify fixes.
- HQ Administrator: Approve or reject non-applicable slot exemptions.

## Steps
1. Call `listDisplayVisits` to locate reviewed visits with display issues (categorized as out-of-stock, misplaced, insufficient facings, or damaged POP material).
2. Store staff corrects the display, uploads fix photos (and optional replenishment reference for stockouts without modifying inventory), and submits for verification (`pending_verify`).
3. If a slot is legitimately not applicable, submit an exemption request for HQ review; store staff cannot self-approve exemptions.
4. Supervisors compare standard, defect, and fix photos side-by-side and record `pass` or `reject` (rejected issues return to `fixing`).

## Input & Expected Outcome
- Input: `{"region_id": "east-china", "status": "completed"}`
- Expected: Authorized visits with raw compliance, unverified slot counts, and open issue summaries.

## Failure & Recovery
- **Self-Verification Blocked**: Submitting and verifying the same issue as the same user returns `403 Forbidden`.
- **Immutable Raw Baseline**: Passing a fix updates post-fix compliance only; the original raw visit compliance rate is never rewritten.

## Prohibited Actions & Redacted Example
- AI must not approve exemptions or verify remediation fixes.
- Redacted example: Issue notes must not include supplier confidential pricing or personal identity numbers.
