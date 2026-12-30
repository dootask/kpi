---
id: paperless-overview.concept
title: Document Vault Concepts, Roles, and Clearance Model
type: concept
feature: paperless
scope: end-user
locale: en
aliases:
  - What is Document Vault
  - Difference between electronic access grants and physical original loans
  - How security clearance and roles work
  - What are retention holds and latest active revisions
related_tools: [getMe, getDashboard, searchAuthorizedDocs, listExpiring, getCustodyStatus, previewBundle]
related_pages: [application]
negative:
  - Does not replace general cloud drives, contract billing ledgers, invoice deduplication, or e-signature suites
  - AI assistants inspect authorized metadata only by default and cannot read confidential raw files, destroy records, or issue external shares
last_verified: "0.1.0"
---

# Document Vault Core Concepts

## 1. Roles & Scope Isolation
- **Administrator / Archivist (`admin` / `archivist`)**: Manages legal entity fonds, category templates, security role bindings, retention holds, and destruction approvals.
- **Certificate Owner (`owner`)**: Maintains assigned licenses, initiates renewals, and hands over ownership upon offboarding; archival destruction always requires an independent approver.
- **Department Viewer (`viewer`)**: Defaults to viewing `public` and `internal` records inside department-mapped fonds without ever learning whether higher-clearance records exist.
- **Exporter (`exporter`)**: Permitted to download files and export qualification ZIP bundles within authorized clearance.
- **Independent Auditor (`auditor`)**: Read-only access to masked audit trail events; cannot view or download document bodies or attachments.

## 2. Dual-Track Electronic Access vs. Physical Custody
- **Electronic Access Grants**: Time-limited, watermarked viewing or download rights scoped to a specific member, revision, and purpose with instant revocation.
- **Physical Custody & Loans**: Tracks cabinet/folder barcodes and physical original checkout, renewal, return inspection, and loss disposition (at most one active loan per physical original).
- **Non-Blocking Separation**: Checking out a physical original never blocks authorized electronic queries, and activating a new certificate revision never clears an active physical loan on the superseded original.

## 3. Security Clearance & Retention Holds
- Four strict clearance tiers: `public` < `internal` < `confidential` < `secret`.
- **Classified Share Prohibition**: `confidential` and `secret` documents are strictly barred from external sharing and iframe embedding.
- **Retention Holds**: Active legal/audit holds block archival destruction until all holds are released and an independent approver authorizes destruction.
