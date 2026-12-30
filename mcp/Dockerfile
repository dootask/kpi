# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM node:20-alpine AS guide-build
WORKDIR /app/guide
COPY guide/package.json guide/package-lock.json* ./
RUN npm install
COPY guide ./
RUN npm run build

FROM alpine:3.20 AS runner
ARG TARGETARCH
ARG DOO_VERSION=latest
ARG DOO_CACHE_BUST=""
WORKDIR /app
RUN : "${DOO_CACHE_BUST}" \
 && apk add --no-cache ca-certificates curl \
 && arch="${TARGETARCH:-amd64}" \
 && if [ "$DOO_VERSION" = "latest" ]; then \
      url="https://github.com/dootask/tools/releases/latest/download/doo-linux-${arch}"; \
    else \
      url="https://github.com/dootask/tools/releases/download/${DOO_VERSION}/doo-linux-${arch}"; \
    fi \
 && curl -fsSL "$url" -o /usr/local/bin/doo \
 && chmod +x /usr/local/bin/doo \
 && apk del curl

COPY --from=guide-build /app/guide/dist ./guide/dist

EXPOSE 7000 7001
CMD ["doo", "mcp", "--server", "http://nginx", "--port", "7000", "--health-port", "7001", "--guide-dir", "/app/guide/dist"]
