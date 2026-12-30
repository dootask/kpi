## Improved

- Accelerated first-screen loading with build-time Brotli and Gzip precompression served directly at zero runtime CPU overhead.
- Removed heavy Excel export libraries and secondary workspace tabs (Approvals, Workload, Reports, Reminder Settings, and task import dialog) from the initial bundle via on-demand lazy loading, while preserving instant SWR tab switching without skeleton flashing.
- Added a zero-delay theme-aware inline launch skeleton (with transparent background preserved in `?embed=1` mode) to eliminate cold-start blank screens.
- Parallelized initial workspace bootstrap requests right after app token acquisition to eliminate serial network waterfalls.
