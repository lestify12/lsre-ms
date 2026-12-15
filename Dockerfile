# syntax=docker/dockerfile:1
# Two images from one file:
#   app    the web server (Next.js standalone output; no source code, no dev tools)
#   tools  migrations, background jobs, scheduler, data import and backups (needs the source and tsx)
# Build:  docker build --target app -t lsre-app .   and   docker build --target tools -t lsre-tools .
# Secrets are never baked in: pass them as environment variables when the containers start.

ARG NODE_VERSION=22
# Match the database server's major version so pg_dump works (Supabase projects run 15 or 17; check with
# `select version()`). Build with --build-arg PG_MAJOR=17, or set PG_MAJOR for docker compose.
ARG PG_MAJOR=16

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:${NODE_VERSION}-bookworm-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# Uploaded documents live on a mounted volume, not in the image.
RUN mkdir -p /data/storage && chown node:node /data/storage
ENV STORAGE_DIR=/data/storage
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# Based on the official PostgreSQL image (PG_MAJOR) so pg_dump/pg_restore match the server, with Node copied in.
FROM node:${NODE_VERSION}-bookworm-slim AS node
FROM postgres:${PG_MAJOR}-bookworm AS tools
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 STORAGE_DIR=/data/storage
COPY --from=deps --chown=postgres:postgres /app/node_modules ./node_modules
COPY --chown=postgres:postgres package.json package-lock.json tsconfig.json ./
COPY --chown=postgres:postgres src ./src
COPY --chown=postgres:postgres scripts ./scripts
COPY --chown=postgres:postgres db ./db
COPY --chown=postgres:postgres ops ./ops
RUN mkdir -p /data/storage /backups && chown postgres:postgres /data/storage /backups
USER postgres
# The image's own entrypoint starts a database server; this image only runs our scripts.
ENTRYPOINT []
CMD ["node", "--import", "tsx", "scripts/scheduler.ts"]
