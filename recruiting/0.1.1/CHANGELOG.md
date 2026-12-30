## Improved

- Faster initial page load via build-time Brotli (`.br`) and Gzip (`.gz`) static asset pre-compression with zero runtime CPU overhead.
- Lighter first-screen bundle by loading Excel (`.xlsx`) export, QR code generation, public career pages, secondary tabs, and detail drawers/modals strictly on demand.
- Added an instant theme-adaptive inline loading skeleton (with transparent background preserved for `?embed=1` iframe embeds) to eliminate cold-start blank screens.
- Parallelized initial workspace data requests right after acquiring the app token to remove startup request waterfalls.
