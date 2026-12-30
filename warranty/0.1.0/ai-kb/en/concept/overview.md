# Warranty Service Overview

Warranty Service manages version-frozen warranty policies, covered asset serial/batch registries, customer claims, eligibility checks, repair and replacement authorizations, repair action revisions, one-to-one replacement bindings, customer confirmations, and fixed-denominator warranty analytics.

## Core Invariants
1. **Non-Retroactive Frozen Policy Versions**: Policies freeze on their effective date. Publishing a newer version never mutates historical eligibility check snapshots.
2. **Authorization Quota Conservation**: Every authorization enforces `approved = used + cancelled + remaining` for both quantities and amounts. Exhausted authorizations reject further consumption (`409 Conflict`).
3. **Strict 1-to-1 Replacement Lineage**: Old and new replacement serials are uniquely linked bi-directionally; duplicate bindings are rejected.
4. **Closure Dual Gate**: Closing a claim requires both a passed/waived repair test (or replacement) and a recorded customer confirmation.
5. **90-Day Repeat Fault Escalation**: Repeat claims matching serial and fault code within the policy window (default 90 days) are automatically linked and escalated without merging the original claim.

## AI Guardrails
AI is strictly read-only: eligibility checklists, customer communication drafts, and repeat fault alerts only. AI must never auto-approve in-warranty eligibility, authorize replacements, or close claims.
