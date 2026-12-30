---
id: brand-concept-dam-rights
locale: en
feature: dam-brand-rights
related_tools:
  - getBrandAsset
  - listBrandAssets
  - listBrandLicenseAlerts
last_verified: "2026-12-29"
---

# Brand Asset Library Scope and "Having a File Does Not Equal Having Rights"

## Role Prerequisites
Applies to all workspace members, designers, brand administrators, legal copyright reviewers, and marketers.

## Core Principles
1. **Clear Boundary**: Cloud drives store arbitrary files, product PIM manages SKU attributes, and proofing tools handle markup. Brand Asset Library (DAM) governs which immutable version is approved for which channel, territory, expiry date, and rendition preset.
2. **Unknown Authorization Is Blocked**: Newly uploaded assets default to unverified and cannot be shared externally until bound to an independently verified license.
3. **Single Complete License Path**: When multiple licenses are attached to an asset version, the engine looks for ONE single verified license satisfying the target date, territory, media channel, and redistribution right rather than stitching broader rights across separate licenses.

## Steps & Example
- **Steps**: Call `listBrandAssets` to filter by type or license status, then call `getBrandAsset` to inspect version history and license summaries.
- **Example**: `listBrandAssets(type="photo", license_status="verified")`
- **Expected**: Returns verified photos with `license_summary` and `external_allowed` flags without streaming raw master binaries.

## Failure Recovery
- If `getBrandAsset` returns `404 ASSET_NOT_FOUND`, verify the asset ID belongs to the current workspace and domain.

## Prohibited Actions & Sanitized Counterexample
- **Prohibited**: Distributing unverified assets externally or treating rights tags as formal legal advice.
- **Counterexample**: Never paste full vendor contract text or personal IDs into prompts; reference only license codes (e.g., `LIC-IMG-2027`) and expiry dates.
