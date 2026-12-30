## Changed

- Migrated the backend from Node.js/TanStack Start to a 100% MoonBit 1.0 Native single binary with a minimal `distroless` runtime image (≤ 35 MB) and a React 19 + Vite 7 + Tailwind v4 SPA frontend, while preserving 100% in-place SQLite schema compatibility with `0.3.1` data volumes.
- Moved true dual-sheet Excel (`.xlsx`) generation (`工时明细` + `项目汇总` with automatic CJK column widths) to client-side SheetJS submitted via `POST /api/exports` for 60-second one-time download short links (returning `404` on second access), while retaining CSV compatibility.
- Added in-memory SWR tab caching across all 5 views (My Timesheet, Approvals, Workload, Reports, and Reminders) and exit-content-frozen modal animations to eliminate skeleton flashing and layout jank.
- Switched Nginx routing to prefix-stripping `proxy_pass` and unified internal periodic missing-timesheet reminder scanning via `@plugin_kit.run_periodic`.
