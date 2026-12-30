## Improved

- Accelerated initial page load with build-time Brotli (`.br`) and Gzip (`.gz`) pre-compression served directly by the backend with zero runtime CPU overhead.
- Reduced first-screen bundle size by dynamically loading Excel export (`xlsx`) on demand and lazily loading secondary tabs (`Swaps & Handover`, `Groups`) and calendar modal editors while preserving zero-flash SWR tab switching.
- Added a zero-delay theme-adaptive inline loading skeleton (with transparent `?embed=1` iframe support) to eliminate blank white/black screens on cold start.
- Parallelized initial workspace data fetching (`/api/me`, schedules, current on-call, and weekly assignments) after a single app token acquisition to remove startup request waterfalls.
