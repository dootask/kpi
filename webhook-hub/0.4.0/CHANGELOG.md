## Changed

- Migrated the backend runtime from Node/TanStack Start to a lightweight MoonBit 1.0 Native single-binary server with a React 19 Vite SPA frontend, reducing the container image size to ~32 MB while preserving 100% SQLite compatibility for in-place upgrades from 0.3.1.
- Enforced strict outbound webhook SSRF validation blocking loopback, RFC1918 private networks, and cloud metadata endpoints (HTTP 400) alongside full TLS/CA verification for outbound HTTPS delivery.
- Added smooth enter/exit transitions with frozen exit content for drawers and modals, plus SWR tab caching with zero skeleton flashes.
