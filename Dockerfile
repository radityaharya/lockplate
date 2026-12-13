# syntax=docker/dockerfile:1.7

FROM --platform=$BUILDPLATFORM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile

COPY index.html tsconfig.json vite.config.ts components.json ./
COPY public ./public
COPY src ./src

RUN bun run routes:gen && bun run build

# Pinned by digest: tag bumps alone never change the bytes we build from.
FROM nginxinc/nginx-unprivileged:1.31-alpine-slim@sha256:a8cb0f33d51fa107c96fd2bd3a71aaf564ec131e9d2bdf8700944f0ed8b170d7 AS runtime

ENV OPENBAO_UPSTREAM=http://openbao:8200 \
    NGINX_RESOLVER=127.0.0.11 \
    LEGACY_UI=false \
    LOGIN_RATE_LIMIT=30r/m \
    TRUSTED_PROXY_CIDR=127.0.0.1 \
    NGINX_ENVSUBST_FILTER='^(OPENBAO_UPSTREAM|NGINX_RESOLVER|LEGACY_UI|LOGIN_RATE_LIMIT|TRUSTED_PROXY_CIDR)$'

COPY docker/nginx.conf /etc/nginx/templates/default.conf.template
COPY LICENSE NOTICE THIRD_PARTY_NOTICES.txt /usr/share/licenses/lockplate/
COPY THIRD_PARTY_NOTICES.txt /usr/share/nginx/html/THIRD_PARTY_NOTICES.txt
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
