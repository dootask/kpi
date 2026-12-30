# Frequently Asked Questions

### Why is closing a claim blocked?
Closing requires (1) a passed repair test, explicit test waiver reason, or 1-to-1 replacement binding, and (2) customer confirmation. Missing either returns `409 Conflict`.

### Do policy updates change existing eligibility records?
No. Policy versions are immutable once effective, and each eligibility check stores a frozen snapshot of the evaluated policy version.

### What happens if a technician reuses an exhausted authorization?
The backend enforces `approved = used + cancelled + remaining` and rejects reuse with `409 Conflict` (`AUTH_EXHAUSTED`). Managers must approve a new authorization for additional work.

### What is the analytics denominator?
First-time fix rate, average resolution time, closed repeat fault rate, and policy cost are strictly computed over closed claims (`closed_claims`), with timezone and methodology included in CSV exports.
