---
id: brand-faq-expiry-withdrawal
locale: en
feature: expiry-withdrawal-recovery
related_tools:
  - listBrandLicenseAlerts
  - getBrandAsset
  - getJob
last_verified: "2026-12-29"
---

# FAQ: Expiry Enforcement, Withdrawal, Quota Accounting, and Recovery

## Role Prerequisites
Applies to brand administrators, copyright reviewers, and campaign distributors.

## Common Questions
1. **Why is a pre-built rendition or active share session blocked the day after a license expires?**
   - Every external download re-verifies live copyright validity, withdrawal state, and share status in real time. Pre-built files or short sessions never bypass expired rights.
2. **Do GET page prefetches or retried downloads double-charge the share quota?**
   - No. `GET /public/brand/{token}` only returns a sanitized projection and never consumes quota. `POST` downloads reserve quota transactionally and reuse the same reservation idempotently for identical `request_key` retries.
3. **If Logo v1 is withdrawn, does an old portal silently serve v2?**
   - Never. Requests for withdrawn v1 are blocked with an explicit replacement hint so administrators can publish an updated collection deliberately.
4. **Can revoking a share delete already-downloaded files on partner devices?**
   - No. Revocation blocks all future requests immediately; offline copies cannot be remotely recalled and require out-of-band notice.

## Failure Recovery
- Interrupted rendition jobs are automatically resumed on server restart and deduplicated by `params_digest`; inspect status via `getJob`.

## Prohibited Actions & Sanitized Counterexample
- **Prohibited**: Manually editing `share_downloads` counts or mutating historical `download_grants` version pointers.
- **Counterexample**: Share only `request_id` and grant IDs (e.g., `shr_xxx`) during troubleshooting; never paste raw portal tokens or passwords.
