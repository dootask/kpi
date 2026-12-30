## Changed

- Migrated the backend to a 100% MoonBit 1.0 Native single-binary server (`gcr.io/distroless/cc-debian12`, image size ≤ 35 MB) with 100% in-place SQLite schema and uploaded attachment compatibility for existing `0.3.2` volumes (`forms-data:/app/data`).
- Migrated the frontend to a pure React 19 + Vite 7 + Tailwind v4 SPA (`base: '/apps/forms/'`) retaining all 18 field types, conditional display logic, multi-page `page_break` jump rules, Radix `AppSelect` (0 native `<select>`), and transparent `?embed=1` iframe embedding with `resize` sync.
- Upgraded Excel (`.xlsx`) export to client-side SheetJS workbook generation with automatic column widths (`!cols`) backed by 60-second one-time signed download short links (`POST /api/exports` -> `GET /api/downloads/:token`, returning `404` on second GET), while preserving CSV compatibility.
- Strengthened transactional option quota protection (`BEGIN IMMEDIATE`), strict Bearer token enforcement (`401` on unauthenticated internal APIs), deep upload inspection blocking `.svg/.html/.js/.php/.exe` and disguised scripts (`400`), and smooth SWR tab switching & animated drawer/modal transitions with frozen exit content.
