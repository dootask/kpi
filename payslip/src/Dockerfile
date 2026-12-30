# syntax=docker/dockerfile:1.7
# Multi-stage dual-arch (linux/amd64, linux/arm64) Dockerfile for DooTask Payslip
# Build context: ./src

# Stage 1: Build React 19 + Vite + Tailwind v4 SPA frontend (runs natively on host arch)
FROM --platform=$BUILDPLATFORM node:22-slim AS frontend-builder

WORKDIR /build/frontend

RUN npm install -g pnpm@10

COPY frontend/package.json frontend/pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile || pnpm install

COPY frontend/ ./
RUN pnpm build

# Stage 2: Build MoonBit 1.0 Native single-binary backend + OpenSSL libcrypto C FFI (amd64 / arm64)
FROM debian:bookworm-slim AS backend-builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    git \
    ca-certificates \
    build-essential \
    libssl-dev \
    dpkg-dev \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://cli.moonbitlang.com/install/unix.sh | bash
ENV PATH="/root/.moon/bin:${PATH}"

WORKDIR /build

COPY packages/ ./packages/
COPY backend/ ./backend/

WORKDIR /build/backend

RUN moon update && moon build --target native --release cmd/server && \
    BIN="$(find _build/native/release -path '*/cmd/server/server.exe' -o -path '*/cmd/server/server' | head -n 1)" && \
    test -n "$BIN" && \
    cp "$BIN" /build/server && \
    strip /build/server && \
    chmod +x /build/server && \
    MULTIARCH="$(dpkg-architecture -qDEB_HOST_MULTIARCH)" && \
    mkdir -p /build/runtime-libs && \
    cp -L "/usr/lib/${MULTIARCH}/libcrypto.so.3" /build/runtime-libs/ && \
    ldd /build/server

# Stage 3: Minimal distroless runtime image (< 40 MB, bundles only libcrypto.so.3)
FROM gcr.io/distroless/cc-debian12 AS runner

WORKDIR /app

COPY --from=backend-builder /build/server /app/server
COPY --from=backend-builder /build/runtime-libs/ /usr/lib/
COPY --from=frontend-builder /build/frontend/dist /app/public

ENV PORT=3000 \
    DATA_DIR=/app/data \
    PAYSLIP_DATA_DIR=/app/data \
    STATIC_DIR=/app/public \
    DOOTASK_SERVER=http://nginx \
    DOOTASK_APP_ID=payslip \
    LD_LIBRARY_PATH=/usr/lib

EXPOSE 3000

ENTRYPOINT ["/app/server"]
