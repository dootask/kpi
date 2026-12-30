---
id: esign-overview.concept
title: E-Sign Concepts, Roles, and Cryptographic Integrity
type: concept
feature: esign
scope: end-user
locale: en
aliases:
  - How does E-Sign prevent tampering
  - Difference between visual stamp and digital signature
  - What does commercial CA trust unknown mean
related_tools: [getMe, getDashboard, listPublicKeys]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# E-Sign Concepts and Trust Model

## Visual Stamps vs Organization Digital Signatures
- **Visual Overlays**: Handwritten signatures, seals, dates, and text are stamped onto the PDF using CropBox and page rotation (0°/90°/180°/270°) calibration for clear human readability.
- **SHA-256 Digest + Organization Ed25519 Detached Signature**: Upon completion, the system computes the SHA-256 digest of the final PDF, signs the canonical `manifest.json` (including the audit hash-chain head) using the organization's Ed25519 private key, and generates an independent Audit Certificate PDF. Altering even a single byte of the signed PDF invalidates verification.
- **Three-Tier Honest Trust Statement**: Completed envelopes and verification results clearly separate:
  1. **SHA-256 Digest Match**: Uploaded PDF matches the finalized digest.
  2. **Organization Ed25519 Signature Valid**: Manifest signature verifies against the published organization public key.
  3. **Commercial CA Trust Unknown**: Self-hosted organization keys are independent of external commercial CAs.

## Roles and State Machine
- **Roles**: Admin, Template Admin, Seal Custodian (authorizes seals per exact document digest), Sender, Signer, CC (completed copy only), Auditor.
- **States**: `draft` → `sent` → `in_progress` → `synthesizing` → `completed`. Any active signer declining immediately terminates the envelope as `declined` and permanently blocks later steps. Voiding immediately invalidates all pending external links.
