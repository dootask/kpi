## Improved

- Faster initial load with build-time Brotli (`.br`) and Gzip (`.gz`) pre-compressed static asset serving and automatic `Accept-Encoding` negotiation.
- Reduced first-screen JavaScript payload by dynamically loading Excel (`.xlsx`) import/export modules, secondary tabs, and editor drawers on demand.
- Added an instant theme-adaptive inline boot skeleton (with transparent `?embed=1` iframe support) to eliminate cold-start white screen flashes.
- Parallelized initial user, project, and test case requests after acquiring the app token to cut startup latency.
