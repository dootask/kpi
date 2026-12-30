---
id: insurance-menu-map-handler-reviewer-finance
locale: en
feature: workspace-navigation-and-rbac
related_tools:
  - getMe
  - listInsurancePolicies
  - listInsuranceClaims
  - listClaimDeadlines
  - getInsuranceMetrics
last_verified: 2026-12-29
---

# Navigation Map & Role Permissions (Handler / Reviewer / Finance / Privacy)

## Role Preconditions
- Applies to all enterprise users entering the Insurance Claims Workbench. Call `getMe` to inspect assigned roles and isolated privacy scope.

## Five Primary Views
1. **Policies**: Inspect active and expired terms, live remaining limits, and endorsement versions; draft, renew, or dual-verify policies.
2. **Claims**: Browse claims, coverage match statuses, and retention holds; report new incidents or open the right-side detail drawer for estimates, documents, settlements, receipts, disputes, and closures.
3. **Deadlines**: Monitor manually verified deadlines showing timezone, rule basis, and last verification date, with auditable extensions.
4. **Settlements**: Compare confirmed settlements, verified net payouts, separate claim fees, and outstanding receivables per claim.
5. **Analytics & Settings**: Inspect role & privacy boundaries, coverage checklist templates, append-only audit events, and redacted CSV exports.

## Privacy & Search Boundaries
- **Admin != Privacy Access**: Configuration administrators do not automatically gain injury or beneficiary read/export rights; explicit privacy authorization is required.
- **No Global Search Registration**: In-app filtering is supported (press `/` outside inputs to focus search), while workspace global `search:` protocol is intentionally not registered.

## Example & Expected Result
- Input: Call `getMe` and `listInsuranceClaims`.
- Expected: Returns caller roles, `has_privacy_access` boolean, and server-side filtered claims.

## Forbidden Actions & Redacted Counterexample
- Never enumerate sensitive attachment IDs or bypass privacy gates via exports.
- Redacted example: Demo staff personas (Yuan Ning, Wei Qing, Shen Xi, Mo Lan, Lin Xi) are strictly fictional.
