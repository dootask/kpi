## Improved

- Significantly accelerated initial page load with build-time Brotli and Gzip pre-compression served directly by the backend with zero runtime compression overhead
- Moved Excel import/export (`xlsx`), Kanban drag-and-drop, public share pages, and secondary modals/drawers to on-demand lazy loading to shrink the initial bundle
- Added an instant theme-adaptive first-screen skeleton shell (with transparent background preserved in `?embed=1` iframe mode) to eliminate cold-start blank flashes
- Parallelized startup API requests with single-flight app token caching to remove serial network waterfalls on open
