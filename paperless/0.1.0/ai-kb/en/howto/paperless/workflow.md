---
id: paperless-workflow.howto
title: Quick Start: Inbox Ingestion, Page OCR Curation, Renewals & Bundles
type: howto
feature: paperless
scope: end-user
locale: en
aliases:
  - How to upload scans and catalog certificates
  - How to transcribe scanned pages for full-text search
  - How to renew expiring licenses and activate a new revision
  - How to build a qualification ZIP bundle
related_tools: [searchAuthorizedDocs, listExpiring, getCustodyStatus, previewBundle]
related_pages: [application]
negative:
  - Never treat unindexed scanned filenames as full-text body matches
  - Never attempt to destroy a record while an active retention hold exists
last_verified: "0.1.0"
---

# Standard Document Vault Workflows

## 1. Safe Inbox Ingestion & Cataloging
1. Open the **Inbox** tab, pick the target legal entity fond, and drop PDFs, scan images, or ZIP archives (validated via magic bytes and decompression budgets).
2. For batch metadata migration, open **CSV Import**, download the UTF-8 BOM template, preview creates/duplicates/errors, and commit.
3. Click **Catalog** on any inbox item to assign legal entity, category, certificate number, owner, security clearance, expiry date (or permanent), and cabinet/folder slot.

## 2. Page-Level OCR Curation & Index Rebuild
1. Open any record showing partial OCR coverage (e.g., `OCR 2/3`) from **Vault** or **Insights & Settings -> Unindexed Scan Queue**.
2. Switch to **Pages & OCR**, select the missing page, transcribe key terms or import a local `.txt` OCR file, and click **Save Page Text & Rebuild Index**.
3. Coverage updates immediately (e.g., `3/3`) and the page becomes searchable with snippet highlights and jump-to-page links.

## 3. Expiry Countdowns & Non-Destructive Revision Renewal
1. Open **Renewals** to inspect Expired, ≤7d, ≤30d, and ≤60d buckets.
2. Click **Create Renewal Task** to prefill a host task with certificate number and expiry date (linked only upon real task confirmation).
3. Click **Register New Revision** once renewed: the new version becomes active immediately while preserving historical validity and any active physical loan on the prior original.

## 4. Qualification ZIP Bundling
1. Open **Bundle Builder**, choose the legal entity fond and required categories, and run **Preview Checklist** to spot missing or expired items.
2. Click **Live-Auth Download ZIP** to export latest active files alongside `manifest.csv` and `SHA256SUMS.txt`.
