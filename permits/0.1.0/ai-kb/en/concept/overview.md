# Permit to Work Concepts & Safety Invariants

Permit to Work manages six high-risk field operations: hot work (`hot_work`), working at height (`working_at_height`), confined space (`confined_space`), temporary electrical (`temp_electrical`), lifting (`lifting`), and excavation (`excavation`).

## State Machine
`draft → submitted → risk_review → awaiting_signoff → issued → active → suspended → closed / expired / revoked`

## Hard Safety Invariants
1. **Area-Time Exclusivity**: Permits in the same area and exclusive work group cannot overlap in valid time unless explicitly waived by an authorized manager/safety officer.
2. **Mandatory Sign-Off & Controls**: Issuance is blocked until every required role (including safety officer) has signed off and all mandatory controls are verified.
3. **Gas Test Validity**: Required for hot work and confined space; `valid_until` must not precede `planned_start_at`, and readings must pass safety thresholds.
4. **Isolation Conservation & Closure**: Isolation points maintain `planned = pending + verified + failed + removed`. Before closing, all points must be `removed` or explicitly converted into a logged residual risk.
5. **Suspension Reconfirmation**: Suspensions exceeding the threshold (default 2 hours) require safety reconfirmation before resuming.
6. **Versioned Extensions & Handovers**: Extensions cannot exceed maximum allowed duration; extensions and personnel replacements create new versions while freezing prior versions read-only.
7. **Expired Permits**: Expired permits cannot be activated.
