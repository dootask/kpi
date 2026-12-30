## Improved

- Accelerated first-screen loading with build-time Brotli (`.br`) and Gzip (`.gz`) pre-compressed static asset delivery.
- Deferred loading of Excel export, QR code generation, public booking pages, and secondary tabs/drawers on demand, significantly reducing initial download size.
- Added a theme-adaptive instant first-paint skeleton (preserving transparent `?embed=1` iframe embedding) to eliminate cold-start blank screens.
- Parallelized initial workspace data fetching to remove serial request waterfalls and shorten time to interactive.
