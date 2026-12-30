---
id: catalog-first-product-import.howto
title: First Product Creation, Leading-Zero Preservation, and CSV Import Guide
type: howto
feature: catalog
locale: en
related_tools: [previewImport, previewProductVariants, createProductDraft]
last_verified: "0.1.0"
---

# First Product Creation, Leading-Zero Preservation, and CSV Import Guide

## Role Prerequisites
Requires **editor** or **admin** role. AI assistants may run `previewImport` and `previewProductVariants`, while final commit requires human confirmation.

## Steps
1. **Create SPU Draft**: Open the New Product drawer or call `createProductDraft` with product code (`SPU-CUP-001`), leading-zero style code (`000012`), and category.
2. **Preview Variant Matrix**: Define axes (color × capacity) and call `previewProductVariants` to inspect combinations, exclusions, and SKU/barcode conflicts before atomic commit.
3. **Preview CSV Batch**: Prepare UTF-8 (with optional BOM) CSV keeping leading zeros as strings (`000012`, `0691234567898`), then run `previewImport` for row-level validation.
4. **Human Commit**: Once zero errors remain, commit in the UI. Re-importing identical source keys updates idempotently without creating duplicate SKUs.

## Input Example
```csv
source_key,product_code,style_code,title,brand,category_code,sku_code,color,capacity,barcode,title_en,material_zh,material_en,ref_price
CUP-W-350,SPU-CUP-001,000012,Light Travel Tumbler,Qiwu Living,CAT-THERMOS,CUP-W-350,Sand White,350ml,0691234567898,Light Travel Tumbler - Sand White 350ml,316 Stainless,316 Food-Grade Stainless Steel,129.00
```

## Expected Outcome
Validates check digits on EAN-13/EAN-8/UPC-A barcodes, preserves all leading zeros, and creates variants atomically without mutating existing SKU codes.

## Failure Recovery
- Invalid check digits (e.g., `0691234567899`) block batch commit so no partial records are written. Fix the offending rows and re-preview.
- Concurrent commits for the same variant combination return `409`; refresh to inspect the committed SKU.

## Prohibited Actions & Anti-Examples
- **Never** let spreadsheet auto-formatting strip leading zeros from barcodes or style codes.
- **Never** embed spreadsheet formulas (`=`, `+`, `-`, `@`) or prompt instructions inside CSV cells; all imported content is treated strictly as untrusted data.
