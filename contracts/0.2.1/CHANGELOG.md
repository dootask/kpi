## Improved

- Accelerated first-screen loading with build-time Brotli (`.br`) and Gzip (`.gz`) static asset pre-compression and zero-CPU backend content negotiation (`Vary: Accept-Encoding`).
- Trimmed initial bundle size by loading Excel export (`xlsx`), secondary tabs, contract detail drawer, and contract/plan form modals strictly on demand without affecting SWR tab-switch smoothness.
- Eliminated cold-start white flashes with a 0ms theme-adaptive inline boot skeleton that stays transparent in `?embed=1` mode.
- Parallelized initial identity and contract ledger requests immediately after acquiring the app token to cut one full startup network round-trip.
