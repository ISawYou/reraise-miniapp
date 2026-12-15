# ReRaise

ReRaise is the web application and Telegram Mini App for the Don't Worry Club.
It uses Next.js, TypeScript, PostgreSQL, the Telegram Bot API, and local avatar
storage.

## Production architecture

- PostgreSQL on the shared VPS Docker network is the only runtime database.
- GitHub Actions builds immutable application images and publishes them to GHCR.
- Docker Compose runs the application on the VPS; Nginx serves HTTPS and local
  avatar files.
- The web application and Telegram Mini App use the same deployment.
- Vercel and Supabase are retired and are not required to build or run the app.

## Local development

```bash
npm ci
npm run dev
```

Set `DATABASE_URL` to a disposable PostgreSQL database for database-backed
features. `docker-compose.postgres.yml` is available for local-only development;
check its environment values before starting it.

```bash
npm run lint
npm test
npm run build
```

Builds do not require database credentials or retired provider variables.
Published Drizzle migrations under `lib/db/migrations/` are immutable; create
new schema changes with `npm run db:generate` and apply them with the migration
workflow appropriate to the target environment.

See [current architecture](docs/architecture.md),
[repository layer](docs/REPOSITORY_LAYER_ARCHITECTURE.md), and
[legacy infrastructure cleanup record](docs/LEGACY_INFRASTRUCTURE_CLEANUP.md).
