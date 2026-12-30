## Improved

- Accelerated initial page load with build-time Brotli and Gzip pre-compressed static assets served directly by the backend with zero runtime compression overhead.
- Reduced first-screen bundle size by loading Excel export, QR code sharing, public page, settings, and drawer modules on demand.
- Added a theme-adaptive instant first-screen skeleton (preserving transparent background in iframe embed mode) to eliminate cold-start blank screens.
- Parallelized initial user profile, category, and announcement list requests on startup to cut an entire network round-trip.
