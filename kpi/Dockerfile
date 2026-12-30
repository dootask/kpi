# syntax=docker/dockerfile:1

# 阶段 1：前端构建（Vite + React + TypeScript + Tailwind，产出 dist/ 及 .br/.gz 预压缩文件）
FROM node:22-alpine AS frontend-builder

WORKDIR /web

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY src/ ./src/
COPY app/ ./app/
COPY components/ ./components/
COPY lib/ ./lib/
COPY public/ ./public/

ENV VITE_BASE_PATH=/apps/kpi
ENV VITE_API_URL=/apps/kpi/api

RUN npm run build

# 阶段 2：Go 后端静态编译（基于 Alpine musl，与精简运行镜像匹配）
FROM golang:1.23-alpine AS backend-builder

RUN apk add --no-cache gcc musl-dev

WORKDIR /app

COPY server/go.mod server/go.sum ./
RUN go mod download

COPY server/ ./

ENV GIN_MODE=release

RUN CGO_ENABLED=1 CGO_CFLAGS="-D_LARGEFILE64_SOURCE" GOOS=linux go build -trimpath -ldflags="-s -w" -o /app/server .

# 阶段 3：精简 Alpine 运行阶段（单一 Go 进程，无 Node.js / Next.js）
FROM alpine:3.21 AS production

RUN apk add --no-cache ca-certificates tzdata

WORKDIR /web

COPY --from=backend-builder /app/server /web/server
COPY --from=frontend-builder /web/dist /web/dist

RUN mkdir -p /web/db /web/public/exports

ENV GIN_MODE=release \
    SYSTEM_MODE=integrated \
    PORT=8080 \
    COMPAT_PORT=3000 \
    STATIC_DIR=/web/dist \
    BASE_PATH=/apps/kpi

EXPOSE 8080 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/health >/dev/null || exit 1

CMD ["/web/server"]
