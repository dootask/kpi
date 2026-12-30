---
id: catalog-spu-sku-channel.concept
title: SPU, SKU, Reference Price, and Channel Distribution Boundaries
type: concept
feature: catalog
locale: en
related_tools: [getProduct, listProducts, getDashboard]
last_verified: "0.1.0"
---

# SPU, SKU, Reference Price, and Channel Distribution Boundaries

## Role Prerequisites
Authorized catalog editors, translators, reviewers, exporters, and admins can inspect catalog records within their workspace/domain scope. Unpublished drafts and internal cost fields are hidden from unauthorized viewers.

## Core Concepts & Boundaries
- **SPU (Standard Product Unit)**: Holds brand, category, shared attributes, multi-locale descriptions, and specification axes (such as color and capacity), e.g., `SPU-CUP-001` with leading-zero style code `000012`.
- **SKU (Stock Keeping Unit)**: Generated from specification combinations with an immutable domain-unique `sku_code` (e.g., `CUP-W-350`), canonical `variant_key`, and leading-zero validated `barcode` (e.g., `0691234567898`).
- **Reference Price vs Quotes/Inventory**: Reference prices are purely informational catalog fields. This workspace does not manage customer quotes, tax calculation, orders, or inventory stock deduction.
- **Channel Distribution Snapshots**: Each channel defines versioned required fields and finite field mappings. Export packages freeze a published revision and its media digests; generating a package does not mean the external marketplace has accepted or listed the product.

## Steps & Example
1. Call `listProducts` to filter by category, status, locale, or missing data.
2. Call `getProduct` to inspect SKUs, localized copy, media license states, and validation issues.

## Expected Outcome
Returns structured product details with exact completeness ratios and `allowed_actions`; internal cost and procurement notes are redacted for AI tools and unauthorized viewers.

## Failure Recovery
On `404`, verify the product ID and confirm the caller has permission to inspect unpublished drafts.

## Prohibited Actions & Anti-Examples
- **Never** treat catalog reference prices as binding sales quotes or inventory ledgers.
- **Anti-example**: Do not copy internal factory cost notes into public localized product descriptions.
