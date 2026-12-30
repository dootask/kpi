---
id: brand-howto-font-license
locale: en
feature: font-license-policy
related_tools:
  - listBrandLicenseAlerts
  - createBrandLicenseDraft
  - getBrandAsset
last_verified: "2026-12-29"
---

# Font Usage Policy, Named Internal Seats, and Copyright Alerts

## Role Prerequisites
- Copyright reviewers verify licenses and configure font usage policies;
- Designers may download licensed internal font packages within the named seat quota.

## Steps
1. **Inspect Alerts**: Call `listBrandLicenseAlerts` to review expiring licenses, unverified drafts, full font seats, and risky share references.
2. **Register Font License**: Use `createBrandLicenseDraft` with `seat_limit` and `redistribution_allowed: false`, then have an independent copyright reviewer verify the certificate in the UI.
3. **Separate Font Rights**: Internal design seats, digital embedding, and external file redistribution are governed independently. Font binaries are metadata-only and never injected into public web pages.

## Example & Expected Result
- **Example**: `listBrandLicenseAlerts()`
- **Expected**: Returns prioritized alerts sorted by severity (`high`, `medium`, `low`).

## Failure Recovery
- `403 FONT_SEAT_LIMIT_REACHED`: All named internal seats are occupied; purchase additional seats or revoke offboarded member assignments.
- External share preview blocked due to font file: Remove the font binary from the collection and instruct external vendors to obtain their own font license or use outlined artwork.

## Prohibited Actions & Sanitized Counterexample
- **Prohibited**: AI must not infer legal clearance, self-verify licenses, or bundle restricted font files into external portals.
- **Counterexample**: Never include commercial license keys or vendor bank accounts in scope notes.
