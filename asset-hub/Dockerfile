# syntax=docker/dockerfile:1.6

FROM node:22-alpine AS web-builder
WORKDIR /src/web
RUN corepack enable pnpm

COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY web .
RUN pnpm build

FROM golang:1.25-bookworm AS go-builder
WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/asset-hub ./cmd/asset-hub

FROM alpine:3.20 AS runner
WORKDIR /app

RUN apk add --no-cache ca-certificates tzdata \
 && mkdir -p /app/data/uploads /app/data/backups /app/public

COPY --from=go-builder /out/asset-hub /app/asset-hub
COPY --from=web-builder /src/web/dist /app/public

ENV NODE_ENV=production \
    PORT=3000 \
    ASSET_HUB_DB_PATH=/app/data/asset-hub.db \
    ASSET_HUB_STATIC_DIR=/app/public

EXPOSE 3000

ENTRYPOINT ["/app/asset-hub"]
