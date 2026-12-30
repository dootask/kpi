## Improved

- Accelerated initial page load with build-time Brotli and Gzip pre-compressed static asset serving, significantly reducing transfer size with zero runtime compression overhead.
- Split secondary tabs, the routing rule editor, drawers, and modals into on-demand lazy chunks to slim down the initial script bundle while preserving instant tab switching without skeleton flashes.
- Added a 0ms theme-adaptive initial skeleton screen (keeping a transparent background in embedded mode) and parallelized startup API requests to eliminate cold-start blank screens and network waterfalls.
