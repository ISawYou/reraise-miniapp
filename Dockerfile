# ── Stage 1: install dependencies ───────────────────────────────────────────
FROM node:20-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ── Stage 2: build ───────────────────────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Give Next.js/Turbopack enough heap in the GitHub Actions Docker builder.
# Build-time only; the production runner does not inherit this setting.
ENV NODE_OPTIONS="--max-old-space-size=4096"

# NEXT_PUBLIC_* vars are baked into the client JS bundle at build time.
# Runtime injection does not affect the client.
ARG NEXT_PUBLIC_TELEGRAM_BOT_ID
ARG NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_TELEGRAM_BOT_ID=$NEXT_PUBLIC_TELEGRAM_BOT_ID
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL

# Database credentials are runtime-only; the image build does not connect to
# PostgreSQL or require production secrets.
RUN npm run build

# ── Stage 3: migrator ────────────────────────────────────────────────────────
# Runs Drizzle Kit (generate/migrate/push/studio) against Postgres. Extends
# `deps`, NOT `builder`, so migration tooling does not run the application
# build or require a database connection. Building from `deps` instead skips
# `next build` entirely — the
# migrator only ever needs node_modules (devDependencies included, so
# drizzle-kit is present) plus the raw source (drizzle.config.ts, lib/db/).
# Placed BEFORE `runner` so `runner` stays the last stage —
# docker-compose.yml's `app` service has no explicit `target:` and must keep
# resolving to `runner` by default. Never built as part of the default
# `docker build` (last stage) and never referenced by it — only reachable
# via an explicit `--target migrator` build, so it has zero effect on the
# production app image.
FROM deps AS migrator
COPY . .
CMD ["npm", "run", "db:migrate"]

# ── Stage 4: production runner ───────────────────────────────────────────────
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Public assets
COPY --from=builder /app/public ./public

# Uploaded avatars land here (see
# lib/repositories/avatar-storage/LocalAvatarStorageRepository.ts).
# Pre-created with nextjs ownership so the non-root runtime user can write
# to it even before docker-compose.yml's bind mount is attached over it.
RUN mkdir -p public/storage/avatars && \
    chown -R nextjs:nodejs public/storage

# Next.js standalone output: when WORKDIR is /app the basename is "app", so
# the standalone server lands at .next/standalone/app/ — copy that directory
# directly into /app so server.js sits at the container root.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./

# Client-side static assets must be at .next/static/ relative to server.js
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

CMD ["node", "server.js"]
