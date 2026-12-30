## Added

- Initial release of **Cross-Project BI Insights (`bi-insights`) v0.1.0**, powered by a 100% MoonBit 1.0 Native single-binary backend with SQLite WAL storage and a React 19 + Tailwind v4 SPA frontend.
- Real-time & scheduled incremental sync engine for DooTask projects and tasks (`projects_cache`, `tasks_cache`, `daily_snapshots`, `sync_runs`) with strict per-user project visibility boundaries.
- 5 executive BI perspectives: Portfolio Health Traffic-Light Board, Delivery Trend & Cycle Analytics (7d/14d/30d/custom), Cross-Project Member Workload Heatmap with overload detection & task drill-down, Overdue & Stale Risk Penetration List with native `openTask` & one-click nudge, and Saved Report Views + Scheduled Weekly Group Digests + 3-worksheet `.xlsx` export via 60s one-time download short link.
- 4-layer cold-start optimization: build-time `.br` (q11) + `.gz` (L9) pre-compressed static serving via `serve_static_with_headers`, dynamic lazy-loading for `xlsx`/secondary tabs/drawers, 0ms theme-adaptive inline boot skeleton, and single-flight app token + parallel bootstrap requests.
