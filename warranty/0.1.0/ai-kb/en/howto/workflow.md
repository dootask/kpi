# Warranty Service Standard Workflow

1. **Policies & Assets**: Configure version-frozen warranty policies and register covered serial/batch assets individually or via CSV preview import.
2. **Claim Intake**: Create a claim with serial number, fault code, symptom, and optional external references (`returns`, `fieldservice`, `oms`). Repeat faults within 90 days are automatically linked and escalated.
3. **Eligibility Check**: Verify purchase date, sales proof, and exclusion clauses against a frozen policy version to produce `in_warranty`, `pending_proof`, or `out_of_warranty`.
4. **Authorization**: Service managers approve visits, parts, labor, or replacement quotas with customer consent.
5. **Repair or Replacement**: Technicians consume authorizations atomically, record repair actions/revisions with test results or explicit waiver reasons, or bind a 1-to-1 replacement serial.
6. **Confirmation & Closure**: Record customer confirmation and close the claim once both test/replacement and customer confirmation gates are satisfied.
