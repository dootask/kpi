# Frequently Asked Questions

- **Why does TRIR display `—` instead of `0`?** Rate metrics require recorded workhours as denominator. Missing workhours display `—` with a missing-project alert so zero is never confused with missing data.
- **Why can't the reporter close their own incident?** Independent review is enforced (`closedBy !== reporterId`) to maintain objective safety assurance.
- **Why are injured person names masked as `***`?** Personal identity and medical notes reside in an isolated restricted table accessible only to authorized medical/HR staff or ACL-granted reviewers.
- **Why is "non-compliance" alone rejected in root-cause analysis?** Investigations must identify underlying engineering, equipment, procedure, or system barrier gaps rather than attributing incidents solely to worker non-compliance.
- **How do I update a closed incident?** Closed facts are immutable. Append a versioned addendum (`v2`, `v3`) or formally reopen the incident with a documented reason.
