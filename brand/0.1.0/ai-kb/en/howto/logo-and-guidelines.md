---
id: brand-howto-logo-guidelines
locale: en
feature: logo-and-guidelines
related_tools:
  - createBrandAssetDraft
  - createBrandGuidelineDraft
  - listBrandAssets
  - getBrandAsset
last_verified: "2026-12-29"
---

# Quick Start: Logo Versioning and VI Guideline Publishing

## Role Prerequisites
- Designers can draft assets and VI guidelines;
- Independent brand reviewers (distinct from the author) approve and activate recommended versions;
- Brand owners publish VI guideline versions.

## Steps
1. **Catalog Logo Draft**: Upload a safe SVG master (scripts, inline event handlers, and external links are strictly rejected) and register metadata via `createBrandAssetDraft`.
2. **Independent Review & Activation**: After submission, a separate brand reviewer approves and activates the recommended version. Prior active versions become `superseded` while historical download records remain permanently linked to their original version.
3. **Publish VI Guidelines**: Draft color palettes, clear-space rules, logo variants, and misuse rules via `createBrandGuidelineDraft`, then publish in the UI.

## Example & Expected Result
- **Example**: `createBrandAssetDraft(code="BR-LOGO-V", title="Vertical Logo", type="logo")`
- **Expected**: Creates a draft asset and reports any same-domain SHA-256 digest duplicate match.

## Failure Recovery
- `422 UNSAFE_SVG`: Strip `<script>`, `on*=` attributes, `<foreignObject>`, and external `href` references from the SVG and re-upload.
- `403 SELF_REVIEW_FORBIDDEN`: Assign an independent brand reviewer to approve the version.

## Prohibited Actions & Sanitized Counterexample
- **Prohibited**: AI must not activate versions or publish guidelines; never upscale raster PNGs as fake vector masters.
- **Counterexample**: Demo personas and brands are fictional sample records; replace with real organizational standards before production rollout.
