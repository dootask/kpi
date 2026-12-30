# syntax=docker/dockerfile:1.7
# Multi-stage Dockerfile for Feature Flags (flags)
# Build context: ./src

# Stage 1: Build React 19 + Vite + Tailwind v4 SPA frontend with .br / .gz precompression
FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend-builder

WORKDIR /build/frontend

RUN corepack enable && corepack prepare pnpm@10 --activate

COPY frontend/package.json frontend/pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile || pnpm install

COPY shared/ ../shared/
COPY frontend/ ./
RUN pnpm build
RUN node -e 'const fs=require("fs"),path=require("path"),zlib=require("zlib");const exts=new Set([".js",".mjs",".css",".html",".svg",".wasm",".json"]);function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(exts.has(path.extname(e.name).toLowerCase())){const b=fs.readFileSync(p);if(b.length<1024)continue;const br=zlib.brotliCompressSync(b,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:11}});if(br.length<b.length)fs.writeFileSync(p+".br",br);const gz=zlib.gzipSync(b,{level:9});if(gz.length<b.length)fs.writeFileSync(p+".gz",gz);}}}walk("dist");'

# Stage 2: Build Go 1.25 static single-binary backend (CGO_ENABLED=0)
FROM golang:1.25-bookworm AS backend-builder

WORKDIR /build/backend

COPY backend/go.mod backend/go.sum* ./
RUN go mod download

COPY shared/ ../shared/
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /build/server ./cmd/server

# Stage 3: Minimal Alpine runtime (~20-40 MB total)
FROM alpine:3.20 AS runner

RUN apk add --no-cache ca-certificates tzdata

WORKDIR /app

COPY --from=backend-builder /build/server /app/server
COPY --from=frontend-builder /build/frontend/dist /app/public

ENV PORT=3000 \
    DATA_DIR=/app/data \
    STATIC_DIR=/app/public

EXPOSE 3000

ENTRYPOINT ["/app/server"]
