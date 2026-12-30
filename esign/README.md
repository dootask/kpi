# E-Sign

An end-to-end electronic signature workbench for PDF contracts, offers, and authorization letters. Built as a self-contained single container with zero external CA fees or SaaS lock-in.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="E-Sign Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Visual PDF Template Designer**: Upload unencrypted PDFs (active scripts/attachments/existing signatures automatically rejected), drag and place Signature, Name, Date, Text, Checkbox, and Seal fields with role color coding, alignment snapping, copy-to-pages, keyboard nudging, versioned templates, prefill variables, and pre-send checks (missing fields, out-of-bounds, overlaps).
- **Flexible Signing Workflows**: Parallel signers at the same step, sequential multi-step routing, CC recipients (completed copy only), expiration deadlines, and CSV batch sending (one envelope per row with validation preview and failed-row retry).
- **Internal & External Signing**: Workspace identity for internal signers; high-entropy one-time invitation links with passcode or OTP challenge for external signers. Includes explicit electronic consent, jump-to-next-required field, handwritten signature pad with redraw, draft save & resume, decline with reason, expiration re-invite, and digest-bound custodian seal approval.
- **Tamper-Evident Synthesis & Verification**: Stamps visible signatures, seals, and fields with PDF CropBox and Rotation (0°/90°/180°/270°) coordinate calibration; generates a signed PDF, an independent SHA-256 hash-chained audit certificate PDF, an Ed25519 detached signature over the canonical manifest, a published organization public key, and a downloadable ZIP evidence bundle.
- **Standalone Verification**: Upload any PDF or enter a verification code to check SHA-256 digest match and Ed25519 organization signature validity without exposing original documents. Clearly distinguishes digest match, organization signature validity, and commercial CA trust status.
