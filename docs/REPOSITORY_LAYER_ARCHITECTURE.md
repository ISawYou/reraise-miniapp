# Repository Layer

## Current structure

Each data domain lives in `lib/repositories/<domain>/`:

```text
<Domain>Repository.ts          stable application contract
Postgres<Domain>Repository.ts  PostgreSQL implementation
index.ts                       direct PostgreSQL instance and type exports
```

`lib/repositories/index.ts` re-exports domain repositories. Features depend on
the contracts and do not import Drizzle or issue SQL directly unless the domain
requires transaction/row-lock semantics that its repository explicitly
supports.

PostgreSQL is the only runtime database. There are no provider-specific
fallbacks or cloud database adapters. `DATABASE_PROVIDER=postgres` remains a
deployment invariant checked by operational scripts; it does not select an
implementation.

## Responsibilities

- **Route handlers and server components:** request parsing, HTTP response
  mapping, and request-level access checks.
- **Features and focused services:** business rules, authorization decisions,
  multi-repository orchestration, and external API calls.
- **Repositories:** data access for a domain, with no business policy or
  request authorization.
- **Drizzle schema and migration chain:** PostgreSQL storage definitions and
  additive schema changes.

Keep repository contracts stable when implementing new data access. Preserve
existing nullability, error behavior, ordering, and transaction boundaries.
Keep multi-domain workflows in features rather than having repositories call
one another.

## Authentication and storage domains

Email OTP, player identity, account linking, sessions, tournaments,
registrations, results, ratings, achievements, seasonal settings, and Floor
Control repositories use PostgreSQL. Mini App authentication still validates
Telegram `initData`; email login and existing player identifiers remain
unchanged.

Avatar storage is a separate filesystem repository, not a database provider.
`LocalAvatarStorageRepository` stores files beneath the persistent local
storage mount and returns same-origin `/storage/` URLs. Preserve that mount and
the current database URL values when changing persistence code.

## Schema and release rules

- Add schema changes with `drizzle-kit generate` and commit a new migration.
- Never edit, rename, reorder, or delete published migration files or snapshots.
- Production migration application goes through the gated GitHub Actions
  workflow, which checks prefix hashes, verifies a backup, and validates the
  complete migration chain after application.
- Integration tests must use an explicitly named disposable PostgreSQL
  database. Tests must fail closed if the target is not loopback/test-only.
- Image builds do not connect to PostgreSQL and do not need runtime secrets.

The repository history and migration audit documents preserve the completed
Supabase-to-PostgreSQL cutover evidence. Those records are historical; they do
not define a runtime adapter or a rollback target.
