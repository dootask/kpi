## Changed

- Migrated the backend from Node.js / TanStack Start to a single MoonBit 1.0 Native binary with a thin OpenSSL `libcrypto` C FFI (`EVP_aes_256_gcm` + `RAND_bytes`) and SQLite WAL, while moving the frontend to a pure React 19 + Vite 7 + Tailwind v4 SPA.
- Preserved 100% byte-level AES-256-GCM ciphertext and HKDF-SHA256 key derivation compatibility with existing `0.1.0` SQLite databases and master keys (in-place upgrade with zero data migration).
- Switched runtime image to minimal `gcr.io/distroless/cc-debian12` bundling only `libcrypto.so.3`, shrinking the container footprint dramatically while lowering memory usage and cold-start latency.
- Added unauthenticated `GET /api/health` endpoint and `/api/credentials` alias alongside `/api/items`; preserved strict zero-plaintext list responses, audited explicit reveal/TOTP endpoints, and user/department RBAC isolation.
- Improved tab switching with SWR-style stale-while-revalidate updates to avoid skeleton flicker on return visits.
