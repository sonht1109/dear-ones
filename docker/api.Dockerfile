# Build stage
FROM golang:1.27-alpine AS builder

RUN apk add --no-cache gcc musl-dev sqlite-dev

WORKDIR /build

COPY api/go.mod api/go.sum ./
RUN go mod download
COPY api/ ./
RUN CGO_ENABLED=1 GOOS=linux go build -ldflags="-w -s" -o dear-ones-api ./cmd/server

# Final stage
FROM alpine:3.24

RUN apk add --no-cache ca-certificates tzdata

# Create non-root user
ARG PUID=1000
ARG PGID=1000
RUN addgroup -g ${PGID} dearones && adduser -D -u ${PUID} -G dearones dearones

WORKDIR /app

COPY --from=builder /build/dear-ones-api .

RUN mkdir -p /data/files && chown -R dearones:dearones /data /app

USER dearones

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:8080/health || exit 1

ENTRYPOINT ["./dear-ones-api"]
