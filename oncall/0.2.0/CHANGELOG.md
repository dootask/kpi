## Changed

- Migrated the backend from Node.js/TanStack Start to a 100% MoonBit 1.0 Native single binary with a minimal `distroless` runtime image (≤ 35 MB) and a React 19 + Vite 7 + Tailwind v4 SPA frontend, while preserving 100% in-place SQLite schema compatibility with `0.1.0` data volumes.
- Moved true dual-sheet Excel (`.xlsx`) generation (`Schedule Details` + `Duty Summary` with automatic CJK column widths) to client-side SheetJS submitted via `POST /api/exports` for 60-second one-time download short links, retaining CSV export compatibility.
- Added in-memory SWR tab caching to eliminate skeleton flashing when switching between Calendar, Swaps & Handover, and Schedule Groups tabs.
- Switched Nginx routing to prefix-stripping `proxy_pass` and unified internal periodic bot reminder scanning via `@plugin_kit.run_periodic`.
