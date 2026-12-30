# Changelog

## 0.1.0

- Initial release of **E-Sign**.
- Visual PDF template designer with strict PDF safety validation (rejects encrypted PDFs, active JavaScript/OpenAction/AA/Launch triggers, attachments, and existing digital signatures), versioned templates, prefill variables, drag-and-drop fields (Signature, Name, Date, Text, Checkbox, Seal), role colors, snap alignment, copy-to-pages, keyboard nudging, and pre-send validation.
- Multi-step sequential and parallel signing workflows, CC recipients, deadline tracking, reminders, decline with reason, void/revocation, expiration re-invite, CSV batch envelope creation with row validation & failed-row retry, and digest-bound custodian seal authorization.
- Internal workspace signing and external high-entropy invitation signing with passcode/OTP challenge, explicit consent, jump-to-next-required, handwritten signature pad, and draft save & resume.
- Rotation-aware (0°/90°/180°/270°) & CropBox-calibrated PDF synthesis, independent SHA-256 hash-chained audit certificate PDF, organization Ed25519 detached signatures with public key publishing, downloadable ZIP evidence bundles, and zero-leakage standalone/embeddable verification.
