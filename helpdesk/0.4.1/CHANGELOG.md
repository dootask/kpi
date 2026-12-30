## Improved

- Accelerated first-screen loading with build-time Brotli (`.br`) and Gzip (`.gz`) pre-compressed static assets served directly with zero runtime compression overhead.
- Trimmed the initial bundle by dynamically loading Excel export (`xlsx`) and portal QR code generation (`qrcode`) only when triggered, and lazily loading public portal pages, analytics, settings, ticket detail drawer, and modal dialogs while preserving flicker-free tab switching.
- Eliminated cold-start white screens with an instant theme-adaptive inline loading skeleton that preserves transparent background rendering in `?embed=1` iframe mode.
- Parallelized workbench startup requests (`/api/me` and initial ticket list) immediately after token acquisition to cut one full network round-trip.
