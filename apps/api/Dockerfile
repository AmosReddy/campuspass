# syntax=docker/dockerfile:1
# One image that runs BOTH the API and the background worker (see infra/render/start.sh).
# Build from the repo root:  docker build -f apps/api/Dockerfile -t campuspass-api .

# ── os: Node + OpenSSL (Prisma's migration engine needs it) ─────────────────
FROM node:24-slim AS os
RUN apt-get update -y \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# ── base: + pnpm ──────────────────────────────────────────────────────────
FROM os AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN npm install -g pnpm@12.23.0
WORKDIR /repo

# ── build: install only what api + worker need, compile TypeScript ─────────
FROM base AS build
COPY . .
# "@campuspass/api..." = the api AND every workspace package it depends on
RUN pnpm install --frozen-lockfile --filter "@campuspass/api..." --filter "@campuspass/worker..."
# pnpm runs workspace builds in dependency order: shared → db (prisma generate) → api, worker
RUN pnpm --filter "@campuspass/api..." --filter "@campuspass/worker..." run build

# ── runtime: small, non-root ─────────────────────────────────────────────
FROM os AS runtime
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build --chown=node:node /repo/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/packages ./packages
COPY --from=build --chown=node:node /repo/apps/api ./apps/api
COPY --from=build --chown=node:node /repo/apps/worker ./apps/worker
COPY --from=build --chown=node:node /repo/infra/render ./infra/render
COPY --from=build --chown=node:node /repo/package.json ./package.json
USER node
EXPOSE 4000
CMD ["bash", "infra/render/start.sh"]
