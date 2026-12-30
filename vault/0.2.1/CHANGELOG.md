## Improved

- Accelerated first-screen loading with build-time Brotli (`.br`) and Gzip (`.gz`) pre-compressed static assets served directly by the backend with zero runtime compression overhead.
- Reduced initial JavaScript bundle size by lazy-loading secondary tabs (Audit Logs, Vault Settings), credential drawers, and fallback toast components on demand while preserving instant SWR tab switching.
- Added a zero-delay theme-adaptive inline skeleton screen (with transparent `?embed=1` support) to eliminate cold-start blank screens across light and dark themes.
- Parallelized initial user profile and credential list loading after acquiring the app token to remove a full network round-trip waterfall on startup.
