# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# UCC Desk — Frontend (React 19 + Vite 8)
# Multi-stage production image.
# Stage 1 (build): builds static assets with Vite.
# Stage 2 (runtime): Nginx serves static assets and reverse-proxies /api to backend.
# ---------------------------------------------------------------------------

FROM node:24-slim AS build
WORKDIR /app

# VITE_API_URL is baked in at build time. Relative "/api" keeps the image
# portable: the browser calls http://<host>:<port>/api/... and Nginx proxies
# to the backend container. No hardcoded server IP in the image.
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM nginx:stable-alpine AS runtime
EXPOSE 80

# Copy built static assets.
COPY --from=build /app/dist /usr/share/nginx/html

# Nginx configuration: SPA fallback, /api proxy, cache headers, gzip.
COPY nginx/default.conf /etc/nginx/conf.d/default.conf

HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1/health || exit 1

STOPSIGNAL SIGTERM

CMD ["nginx", "-g", "daemon off;"]
