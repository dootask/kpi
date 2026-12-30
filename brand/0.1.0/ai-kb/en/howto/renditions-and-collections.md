---
id: brand-howto-renditions-collections
locale: en
feature: renditions-and-collections
related_tools:
  - previewBrandRendition
  - createBrandCollectionDraft
  - previewBrandShare
last_verified: "2026-12-29"
---

# Local Bounded Renditions and External Share Eligibility Preview

## Role Prerequisites
- Designers and marketers may preview renditions, draft collections, and run share eligibility checks;
- Brand administrators create and revoke external portals in the UI.

## Steps
1. **Preview Rendition**: Call `previewBrandRendition` on a PNG/JPEG version to verify format eligibility, total pixel budget, and `params_digest` deduplication.
2. **Assemble Collection**: Call `createBrandCollectionDraft` binding fixed asset versions and optional rendition presets.
3. **Pre-check External Sharing**: Call `previewBrandShare` with target purpose, territory, and media channel to inspect every item's pass/block status before creating a share grant.

## Example & Expected Result
- **Example**: `previewBrandRendition(id="asv_cup_v1", preset_id="prs_ecom_800")`
- **Expected**: Confirms `eligible: true`, pixel budget compliance, exact `800x800` output dimensions, and deterministic `params_digest`.

## Failure Recovery
- PSD/AI masters return `eligible: false`: Expected boundary; distribute the original file and attach a separate PNG/JPEG preview image.
- Oversized image rejected by pixel budget: Downscale locally in design software before cataloging.

## Prohibited Actions & Sanitized Counterexample
- **Prohibited**: AI must not invoke `createBrandShare`, issue portal tokens, or access share passwords.
- **Counterexample**: Do not store external partner phone numbers or personal emails inside collection descriptions.
