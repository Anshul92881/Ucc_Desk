# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# UCC Desk — Backend (Express.js + MySQL)
# Multi-stage production image.
# Stage 1 (deps): installs production dependencies only.
# Stage 2 (runtime): slim runtime image, non-root user, graceful shutdown.
# ---------------------------------------------------------------------------

FROM node:24-slim AS deps
WORKDIR /app

# Install production dependencies only (no dev tools, no tests).
# package-lock.json guarantees reproducible, deterministic installs.
COPY package.json package-lock.json ./
RUN npm ci --only=production --ignore-scripts

FROM node:24-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5000

# Copy only production dependencies from the deps stage.
COPY --from=deps /app/node_modules ./node_modules

# Copy application source (uploads/ and .env are excluded via .dockerignore).
COPY . .

# Never produce a healthy but incomplete backend image. These files are part of
# the UCC processing startup path and must survive the Docker build context.
RUN test -f /app/server.js && \
    test -f /app/config/webhookProcessing.js && \
    test -f /app/services/schemaMigration.js && \
    test -f /app/services/uccWebhookScheduler.js && \
    test -f /app/services/uccWebhookJobRunner.js && \
    test -f /app/services/uccWebhookProcessor.js && \
    test -f /app/services/uccWebhookStore.js && \
    test -f /app/services/webhookClient.js && \
    node -e "const cron = require('node-cron'); if (!cron.validate('*/2 * * * *')) throw new Error('node-cron rejected */2 * * * *'); require('mysql2'); require('express');"

# Persistent upload directory + non-root runtime user.
RUN mkdir -p /app/uploads && \
    groupadd -r nodeapp && \
    useradd -r -g nodeapp -d /app -s /sbin/nologin nodeapp && \
    chown -R nodeapp:nodeapp /app

USER nodeapp

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/api/health').then((r) => { if (!r.ok) process.exit(1); }).catch((e) => { process.exit(1); })"

STOPSIGNAL SIGTERM

CMD ["node", "server.js"]
