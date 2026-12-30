## Changed

- Migrated the backend to a 100% MoonBit 1.0 Native single-binary server (`gcr.io/distroless/cc-debian12`, image size ≤ 35 MB) with zero-regression compatibility for existing `0.1.0` SQLite ledgers, payment plans, alert settings, and uploaded scan directories.
- Migrated the frontend to a pure React 19 + Vite 7 + Tailwind v4 SPA with SheetJS client-side dual-sheet `.xlsx` generation (`Contracts` + `Payment Plans`) backed by 60-second one-time signed download links (`POST /api/exports` -> `GET /api/downloads/:token`).
- Strengthened security boundaries with strict Bearer token enforcement on all internal APIs, one-time download link consumption (404 on second GET), and deep upload inspection blocking `.svg/.html/.js/.php/.exe` and disguised script payloads.
- Polished UI interactions with SWR tab switching (zero skeleton flicker), frozen drawer/modal exit content, and `ring-inset` KPI selection highlights.
