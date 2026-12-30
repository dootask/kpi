---
id: paperless-rules.faq
title: FAQ: OCR Coverage, Zero-Leakage Search, Renewals & Live Bundle Re-Auth
type: faq
feature: paperless
scope: end-user
locale: en
aliases:
  - Why does a 3-page PDF show OCR 2/3
  - Does searching a secret certificate number leak its existence
  - Can a new revision activate while the old original is checked out
  - Why did a previously created bundle fail to download after revocation
  - Why can confidential certificates not be shared externally
related_tools: [searchAuthorizedDocs, listExpiring, getCustodyStatus, previewBundle]
related_pages: [application]
negative:
  - Do not probe restricted certificates via file upload hashes or certificate number searches
  - Dynamic watermarks support traceability only and do not prevent physical photography
last_verified: "0.1.0"
---

# Document Vault FAQ & Recovery Rules

## Q1: Why does a 3-page certificate show `OCR 2/3`?
- **Allowed roles**: Administrators, archivists, and the assigned owner.
- **Explanation**: Document Vault performs zero cloud OCR by default. If page 2 is a pure scanned image without embedded text, coverage honestly shows `2/3` and filenames are never counted as full-text hits.
- **Recovery**: Open **Pages & OCR**, pick page 2, import local OCR text or transcribe manually, and save to rebuild the index immediately to `3/3`.

## Q2: Will a low-clearance user learn that a secret certificate exists by searching its number or uploading the same file?
- **No**. Candidate filtering by fond scope and clearance always runs server-side before counting, snippet generation, or SHA-256 deduplication.
- **Masked counter-example**: An `internal`-clearance member searching `secret` patent `ZL202410982311.6` or uploading the identical PDF receives `0` search hits and `duplicate: false`.

## Q3: Can a renewed certificate take effect while the prior physical original is still checked out?
- **Yes**. Activating a new revision creates a separate physical custody entry for the new original and leaves the existing physical loan on the superseded original intact until returned and inspected.

## Q4: Why did downloading an existing qualification bundle fail immediately after access revocation?
- Every ZIP download (`/api/bundles/{id}/download`) re-verifies live download authorization (role clearance or unrevoked, unexpired `access_grant` with `allow_download`) for every document in the bundle. Revocation takes effect instantaneously with HTTP `403`.

## Q5: Why is destruction blocked on an expired certificate?
- Destruction is blocked whenever (1) an active **Retention Hold** exists (`409 retention_hold_active`), (2) a physical original is still checked out, or (3) the approver is identical to the operator (independent dual approval required).
