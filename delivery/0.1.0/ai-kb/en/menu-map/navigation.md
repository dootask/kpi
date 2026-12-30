---
id: delivery-menu-map-en
locale: en
feature: delivery-navigation
related_tools:
  - getMe
  - getDashboard
  - listMyStops
  - getPodStatus
  - listUnclearedReturns
  - draftRoute
last_verified: "2026-12-29"
---

# Proof of Delivery Navigation Map

| Tab / View | Primary Roles | Capabilities |
|---|---|---|
| **Today** (`?tab=today`) | Driver / Dispatcher / Admin | KPI overview, active routes & stops, manifest printing, route closure, launch Driver Stop View |
| **Dispatch** (`?tab=dispatch`) | Dispatcher / Admin | Create/clone routes, UTF-8 BOM CSV import, add split stops, manual stop reordering, driver reassignment with audit trail |
| **Exceptions** (`?tab=exceptions`) | Clerk / Dispatcher / Admin | Return handoff scan clearance, shortage/damage adjudication, redelivery scheduling, workspace task creation, formula-safe returns CSV export |
| **PODs** (`?tab=pods`) | Authorized Roles | Search archived PODs, inspect SHA-256 digests & signatures, isolated A4 / 80mm thermal printing, dispute amendments, dual-tab QR & iframe share modal |
| **Analytics** (`?tab=analytics`) | Clerk / Dispatcher / Admin | Driver & route first-pass rates, missing PODs, rejection metrics, reassignment history, audit logs |
| **Driver Stop View** | Driver | Large-touch load scan, arrival, conservation steppers, proxy attribution, photos, signature pad, fixed `"Pending Sync N"` bar |
| **Public Customer Portal** (`/p/:token`) | External Customer | Single-stop progress view, verification-code independent sign-off, supports `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en` |
