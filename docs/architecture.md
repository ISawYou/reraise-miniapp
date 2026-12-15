# Архитектура ReRaise

## Production topology

Production consists of the ReRaise application container on the shared VPS,
PostgreSQL on the shared Docker network, GitHub Actions, GHCR, Docker Compose,
Nginx, and local avatar storage. The website and Telegram Mini App use the same
application deployment. Vercel and Supabase are retired and are not runtime or
build dependencies.

The deploy workflow builds the immutable image on a GitHub runner, publishes it
to GHCR by commit SHA, then promotes that image through the canonical Compose
configuration. `/api/health` is the application health endpoint. Production
database credentials are runtime-only; image builds do not connect to a
database.

## Application layers

```text
Route / Server Component
        ↓
Feature (validation, authorization orchestration, business rules)
        ↓
Repository interface and PostgreSQL implementation
        ↓
Drizzle / PostgreSQL
```

- `app/` contains App Router pages and API routes.
- `features/` and focused `lib/` modules implement business rules and coordinate
  repository operations.
- `lib/repositories/<domain>/` contains stable domain interfaces and the
  PostgreSQL implementation selected directly by each domain's `index.ts`.
- `lib/db/schema/` and `lib/db/migrations/` define PostgreSQL storage.
- Repository interfaces remain the application boundary; PostgreSQL is the
  single implementation. There is no runtime provider fallback.

Keep business rules, permissions, and multi-domain orchestration out of
repositories. Add a repository method when a domain operation needs new data
access, then call it from the owning feature.

## Database and migrations

`DATABASE_URL` is the PostgreSQL connection string. Production Compose points it
at the PostgreSQL container on the shared Docker network. `DATABASE_PROVIDER`
is retained as a deployment invariant checked by operational workflows; it
does not select a second runtime adapter.

`lib/db/schema/` is the current Drizzle schema. Migration files already
published under `lib/db/migrations/` are immutable: never edit, reorder, or
remove them. Generate additive changes with `npm run db:generate`. Apply
production migrations only through the gated Production Migrations workflow,
which validates the existing prefix, creates and verifies a backup, applies
pending migrations, and checks the full chain.

Historical cutover plans and reports remain in `docs/` as audit evidence. They
describe prior events and are not operational instructions for a live
Supabase/Vercel deployment.

## Authentication and identities

- Email login uses the existing one-time-code flow. Codes and account/session
  state are stored through PostgreSQL repositories.
- Telegram Mini App authentication continues to validate Telegram `initData`;
  existing Telegram player identities remain in the PostgreSQL `players` table.
- Account linking and merge flows use the existing player and merge-intent
  repositories and preserve established player IDs.
- Web sessions use the signed application session cookie. Origin checks protect
  cookie-authenticated mutations.

Retiring a database adapter must not change auth contracts, cookie behavior,
Telegram identity validation, or account linking.

## File storage

User-uploaded and synchronized Telegram avatars use
`LocalAvatarStorageRepository`. Files live under the host's application storage
bind mount and are served through the same-origin `/storage/` path. The local
directory survives container replacement. Do not introduce cloud storage
credentials or move/delete avatar files as part of an application release.

## Other integrations

Telegram Bot API, Resend, Google Sheets, Poker Clock, and Finance integrations
are service integrations, not database providers. Their credentials and
behavior are separate from PostgreSQL configuration and must remain unchanged
by database-provider cleanup.

## Local commands

```bash
npm ci
npm run dev
npm run lint
npm test
npm run build
npm run db:generate
npm run db:migrate
```

Database-backed tests must use an explicitly disposable PostgreSQL instance.
Build and unit tests must run with Vercel/Supabase variables absent.

## Release controls

- Build and test changes before publishing a Draft PR.
- Preserve the shared production deployment lock and canonical Compose file.
- Do not merge or deploy before independent acceptance.
- Do not change production data or shared VPS services during this cleanup.
