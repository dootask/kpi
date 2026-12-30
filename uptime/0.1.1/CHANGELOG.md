## Improved

- Accelerated initial page load with build-time Brotli (`.br`) and Gzip (`.gz`) pre-compression and zero-CPU static content negotiation.
- Split heavy Excel (`.xlsx`) export, QR code generation, public status page, and secondary tabs/modals into on-demand lazy chunks to dramatically shrink the first-screen bundle.
- Added a zero-latency theme-adaptive inline skeleton (with transparent background preserved in `?embed=1` iframe mode) to eliminate cold-start white screen flashes.
- Parallelized initial user profile and monitor overview requests after authentication to cut startup network round-trips.
