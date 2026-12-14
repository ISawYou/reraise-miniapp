# Tournament trophy collection

The profile trophy collection is a separate read-only view over canonical completed tournament results. It does not alter achievements, rating, tournament art, XP, levels, loyalty, or result writes.

## Canonical result semantics

- A tournament trophy victory is a persisted `results` row with `place = 1`, joined to a `tournaments` row whose status is `completed`.
- Format identity comes from the persisted `tournament_type` field and the existing 14-member `TournamentType` union. Results are not inferred from title, artwork, rating points, or achievement state.
- Historical completed results are included. Each qualifying event appears once in its format history and links to the existing `/tournaments/{id}` route.
- The “Финал месяца” preset persists as `classic` with `is_final = true`; it counts as a Classic win because that is its canonical stored format.
- The Championship cup from the approved art set is intentionally excluded. The schema has no championship format or canonical championship-award relation; no award meaning or rule is inferred pending owner approval.
- Existing database uniqueness constraints prevent duplicate player/tournament outcomes and duplicate places within a tournament. This work adds no tie, cancellation, or special-event interpretation.

## Data and assets

`GET /api/players/{id}/trophies` resolves merged player identities and returns a small per-format counter summary. PostgreSQL groups counts in SQL; the legacy Supabase adapter pages through only the minimal tournament-format field in batches of 1,000. Adding `?format={slug}` loads event names and dates only for the selected format. Both reads use the existing result repository and completed, first-place filters. No schema or migration changes are required.

The profile links separately to achievements and to tournament trophies. All 14 formats appear with earned/locked states, counts, and a per-format history view. Histories display event name and Moscow-local date, and link to the current tournament detail/results route. The same read-only API is available for the player's own and public profiles.

Runtime uses the approved 384px-or-smaller transparent mobile derivatives from [Draft PR #72](https://github.com/ISawYou/reraise-miniapp/pull/72), copied to `public/trophies/formats/`. `next/image` serves responsive optimized renditions and below-the-fold medals are lazy-loaded. Original medal artwork and existing tournament/achievement artwork are unchanged. The championship artwork is not copied into runtime assets.

## Screenshots and focused verification

The `Tournament Trophy Collection Verification` workflow applies migrations to disposable PostgreSQL, seeds synthetic identities/results, builds the production app, signs a synthetic player session cookie, and captures authenticated screenshots from the actual profile, collection, and format-history routes. It verifies all 14 medal files load and measures horizontal overflow in the browser at 390px. Screenshots are uploaded as `trophy-collection-authenticated-screenshots`.

For a disposable local PostgreSQL database only:

```sh
npm ci
DATABASE_PROVIDER=postgres DATABASE_URL=postgres://... npm run db:migrate
DATABASE_PROVIDER=postgres DATABASE_URL=postgres://... npx vitest run features/__tests__/tournament-trophies.test.ts lib/repositories/result/__tests__/profile-history-query.test.ts 'app/api/players/[id]/trophies/__tests__/route.test.ts'
npm install --no-save --package-lock=false @playwright/test
npx playwright install chromium
DATABASE_PROVIDER=postgres DATABASE_URL=postgres://... node tests/trophy-collection/seed.mjs
DATABASE_PROVIDER=postgres DATABASE_URL=postgres://... SESSION_SECRET=synthetic-trophy-collection-ci-session-secret npm run build
mkdir -p .next/standalone/.next/static
cp -R .next/static/. .next/standalone/.next/static/
cp -R public .next/standalone/public
DATABASE_PROVIDER=postgres DATABASE_URL=postgres://... SESSION_SECRET=synthetic-trophy-collection-ci-session-secret npx playwright test --config tests/trophy-collection/playwright.config.mjs
```

Set the same inert public Supabase placeholder values used by the CI workflow when running locally. The Playwright server is the built production app on `127.0.0.1:3035`; all seed records and cookies are synthetic. Do not point these commands at production.
