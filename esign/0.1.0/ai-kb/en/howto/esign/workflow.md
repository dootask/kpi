---
id: esign-workflow.howto
title: Designing Templates, Sequential/Parallel Routing, CSV Batch, and Offline Verification
type: howto
feature: esign
scope: end-user
locale: en
aliases:
  - How to design an e-sign PDF template
  - How to set up parallel then sequential signing
  - How to send batch envelopes via CSV
  - How to verify a signed PDF offline
related_tools: [validateTemplate, draftEnvelope, getSigningProgress, verifyPublicDocument]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# E-Sign Workflow Guide

## 1. Upload PDF & Design Fields
1. Open **Templates** and upload an unencrypted PDF without active scripts (`/JavaScript`, `/OpenAction`) or existing signatures.
2. Place Signature, Seal, Name, Date, Text, or Checkbox fields on pages, assign signer roles with step numbers, use snap alignment, arrow-key nudging, or copy-to-all-pages.
3. Run **Validate** before sending to catch missing signer fields, out-of-bounds boxes, or overlaps.

## 2. Parallel, Sequential, and CC Routing
- Assign the same `stepOrder` (e.g., 1) for parallel signers; higher `stepOrder` (e.g., 2) waits until all signers in earlier steps complete.
- Internal signers authenticate via workspace identity; external signers receive high-entropy links protected by passcode or OTP challenge.

## 3. CSV Batch Envelopes
- Open **CSV Batch**, download the UTF-8 BOM template CSV, preview and validate every row, confirm batch execution, and retry only failed rows without duplicating succeeded envelopes.

## 4. Public & Offline Verification
- Drop any PDF in **Archive & Verify** or the standalone verify page to check integrity without leaking source documents.
- Download the Evidence ZIP (`signed.pdf`, `audit-certificate.pdf`, `manifest.json`, `manifest.sig.b64`, `public-key.pem`) to verify offline with `sha256sum` and `openssl pkeyutl -verify`.
