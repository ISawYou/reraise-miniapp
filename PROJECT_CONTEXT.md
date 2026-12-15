# Project Context

`reraise-miniapp` is the Don't Worry Club website and Telegram Mini App. The
current production stack is Next.js, TypeScript, PostgreSQL on the shared VPS
Docker network, GitHub Actions, GHCR, Docker Compose, Nginx, and local avatar
storage. Vercel and Supabase are retired.

## Architecture

- `app/`: website pages and API routes.
- `features/`: business rules and orchestration.
- `lib/repositories/`: domain data interfaces and PostgreSQL implementations.
- `lib/db/schema/` and `lib/db/migrations/`: PostgreSQL schema and immutable
  migration history.
- `components/`: reusable UI.
- `config/` and `types/`: application configuration and domain/database types.

The website and Telegram Mini App use one VPS deployment. Web authentication
uses email one-time codes; Mini App authentication uses Telegram `initData`.
Both flows preserve established player identities and account linking.
Uploaded and Telegram-synchronized avatars are stored on local persistent
storage and served from the application domain.

## Data and deployment rules

- PostgreSQL is the only runtime database. Repository factories instantiate
  PostgreSQL implementations directly; there is no provider fallback.
- `DATABASE_PROVIDER=postgres` remains a deployment invariant for operational
  workflows. `DATABASE_URL` is runtime-only and is not required for image build.
- GitHub Actions builds an image tagged by commit SHA, publishes to GHCR, and
  deploys via the canonical Compose configuration under the shared lock.
- Published migration files are immutable. Add new schema changes with a new
  generated migration; never rewrite or delete an applied migration.
- Database tests use explicitly disposable PostgreSQL databases. Never point a
  test or local migration command at production.
- Keep Telegram, email, Google Sheets, Poker Clock, and Finance integrations
  independent of database cleanup.

See `docs/architecture.md` and `docs/REPOSITORY_LAYER_ARCHITECTURE.md` for
current design details. `docs/LEGACY_INFRASTRUCTURE_CLEANUP.md` records retired
assets and the external cleanup checklist. Older migration and cutover reports
are retained as historical audit evidence.

## Graphify

Use the repository's existing `graphify-out/` graph to navigate dependency
relationships before architectural changes, then verify every finding against
the current source files because generated graphs can lag behind `main`. From
the repository root, `python -m graphify query`, `path`, and `explain` inspect
the graph; run `python -m graphify update .` after changing module relationships.
Do not index credentials or environment files.
