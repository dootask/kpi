---
id: brand-menu-map-roles
locale: en
feature: brand-legal-partner
related_tools:
  - getMe
  - getDashboard
  - listBrandAssets
  - listBrandLicenseAlerts
last_verified: "2026-12-29"
---

# Navigation Map and Role Segregation

## Role Prerequisites
Call `getMe` to inspect the authenticated member's workspace roles (`admin`, `brand_reviewer`, `copyright_reviewer`, `designer`, `viewer`).

## Navigation & Ownership Map
| Section | Capabilities | Primary Roles |
|---|---|---|
| Assets | Grid/table browsing, filtering, draft cataloging, CSV import, purpose-verified downloads | All members (write/review by role) |
| Guidelines | Logo variants, color swatch copy, clear-space & misuse rules, VI version publishing | Designers draft; Brand owners publish |
| Rights & Fonts | Expiry/risk alerts, license registration & independent review, named font seats | Copyright reviewers, legal, admins |
| Collections | Campaign packs, external eligibility preview, controlled portal creation & revocation | Marketers preview; Brand admins issue |
| Tasks | Local rendition presets, rendition queue, compliance CSV/ZIP exports, audit log | Designers, brand admins |

## Example & Expected Result
- **Example**: `getDashboard()`
- **Expected**: Returns active asset count, valid licenses, risk alert count, active shares, and workspace storage utilization.

## Failure Recovery
- `403 FORBIDDEN`: Request role assignment from a workspace administrator in application configuration.

## Prohibited Actions & Sanitized Counterexample
- **Prohibited**: Never expose external share tokens or passwords to AI agents, and never allow AI to publish assets, verify licenses, or issue external links.
- **Counterexample**: External partners only receive minimal `/public/brand/{token}` projections and must never access internal APIs or directory lists.
