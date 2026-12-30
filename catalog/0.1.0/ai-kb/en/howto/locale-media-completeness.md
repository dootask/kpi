---
id: catalog-locale-media-completeness.howto
title: Multi-Locale Fallback, Media License Checks, and Exact Completeness Denominator
type: howto
feature: catalog
locale: en
related_tools: [validateProduct, saveProductLocaleDraft, getProduct]
last_verified: "0.1.0"
---

# Multi-Locale Fallback, Media License Checks, and Exact Completeness Denominator

## Role Prerequisites
Catalog editors, translators, and admins can maintain locale drafts and run channel validation.

## Steps
1. **Honest Fallback Preview**: Call `getProduct` with `preview_locale=en-US`. Missing fields display baseline `zh-CN` values marked `is_fallback: true` for preview only.
2. **Save Target Locale Draft**: Call `saveProductLocaleDraft` to save sanitized HTML descriptions and localized SKU attributes.
3. **Validate Against Channel Rule**: Call `validateProduct` with `channel_code` (e.g., `EXPORT_CATALOG`) to compute `satisfied_count / total_count` and exact blocking issues.
4. **Resolve Blockers**: Inspect the Missing Data tab to locate missing SKU primary images or expired external media licenses.

## Input Example
```json
{
  "channel_code": "EXPORT_CATALOG"
}
```

## Expected Outcome
For 4 active SKUs with 3 fixed channel requirements per SKU (`en_title`, `en_material`, `primary_image` = 12 total items), missing one SKU primary image yields `11 / 12` (`91.67%`) and blocks export while naming the exact SKU (`CUP-G-500`).

## Failure Recovery
- Fallback text never increases target locale completeness. Enter the actual target language value and re-validate.
- If a primary image has an `expired` or `revoked` license, base product editing remains allowed, but export and sharing remain blocked until replaced with a valid asset.

## Prohibited Actions & Anti-Examples
- **Never** represent baseline fallback text as completed target-locale translation.
- **Never** embed `<script>`, `<iframe>`, or external tracking tags in rich text descriptions.
