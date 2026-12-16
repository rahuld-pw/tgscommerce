# syntax=docker/dockerfile:1.7
# Images for the VPS (D-103). Build from the repo root:
#   docker build -f deploy/vps/Dockerfile --target web -t gk-web .
#   docker build -f deploy/vps/Dockerfile --target worker -t gk-worker .
# CI builds both and pushes them to GHCR (.github/workflows/deploy-vps.yml).
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1 CI=1
RUN corepack enable
WORKDIR /repo

# ---- web: Next.js standalone build ----
FROM base AS web-build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@gk/web..."
# Read at build time: public Sentry settings, the image optimizer and its allowed bucket host.
ARG NEXT_PUBLIC_SENTRY_DSN=
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT=production
ARG NEXT_PUBLIC_APP_VERSION=
ARG IMAGE_OPTIMIZATION=on
ARG SUPABASE_URL=
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    NEXT_PUBLIC_SENTRY_ENVIRONMENT=$NEXT_PUBLIC_SENTRY_ENVIRONMENT \
    NEXT_PUBLIC_APP_VERSION=$NEXT_PUBLIC_APP_VERSION \
    IMAGE_OPTIMIZATION=$IMAGE_OPTIMIZATION \
    SUPABASE_URL=$SUPABASE_URL
RUN pnpm --filter @gk/web build

FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=web-build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
# Writable cache for optimised images; /data holds local storage (STORAGE_LOCAL_DIR=/data/storage).
RUN mkdir -p apps/web/.next/cache /data/storage /data/storage-private \
  && chown -R node:node apps/web/.next/cache /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

# ---- worker: production deps for the worker and the packages it uses (TS run by tsx) ----
FROM base AS worker-deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages ./packages
COPY apps/worker ./apps/worker
# The lockfile lists every app; their manifests are enough for a filtered install.
COPY apps/web/package.json ./apps/web/package.json
COPY apps/mobile/package.json ./apps/mobile/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@gk/worker..."

FROM ${NODE_IMAGE} AS worker
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=worker-deps --chown=node:node /repo ./
USER node
WORKDIR /repo/apps/worker
# `migrate` applies pending migrations (deploy.sh runs it before switching web containers).
CMD ["node_modules/.bin/tsx", "src/main.ts"]
