## Improved

- Added build-time Brotli (`.br`) and Gzip (`.gz`) pre-compression for static assets with zero-CPU content negotiation (`Content-Encoding` & `Vary: Accept-Encoding`), significantly reducing first-screen transfer size.
- Moved heavy libraries (`xlsx`, `qrcode`) and secondary routes, designer, responses, and modal views to on-demand lazy loading, keeping the initial bundle slim while preserving smooth SWR tab switching.
- Added an instant theme-adaptive inline boot skeleton (`#F2F3F5` light / `#0F0F11` dark) to eliminate cold-start white flashes while preserving full transparency for `?embed=1` iframe embeds.
- Parallelized initial token acquisition with `/api/me` and form list loading to eliminate startup request waterfalls and speed up workbench launch.
