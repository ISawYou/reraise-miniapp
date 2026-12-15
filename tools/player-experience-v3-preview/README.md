# Player Experience V3.2 local preview

This helper is only for a local disposable PostgreSQL instance. It uses synthetic accounts and the actual Next.js Home/profile routes. Do not point it at a shared, staging, or production database.

For the owner's local review, double-click `Open-Player-Experience-V3.2.command` in Finder. It starts or reuses an isolated local PostgreSQL cluster/database (`reraise_v3_2`), applies the repository's existing migrations, seeds synthetic accounts, starts the built app on loopback at port 3043, and opens a browser with account/screen and Winter ON/OFF controls. The switcher supports Home, own/public profiles, and the visitor's view of the collector profile. Keep the Terminal window open while reviewing.

## Start

The Finder command supplies a disposable `DATABASE_URL`, a local-only `SESSION_SECRET`, `DATABASE_PROVIDER=postgres`, and synthetic placeholder integration settings. It intentionally leaves the emergency winter override unset so the local database switch can turn the theme on and off. It never uses production credentials or data.

The focused production build compiles the real Home/Profile routes, their existing achievement/trophy/result/team/tournament destinations, Home navigation destinations, and all API routes. A repository-wide Next build currently encounters the unchanged `OPERATOR_SECTIONS` named export in `app/admin/page.tsx`; the preview launcher scopes its build to the routes under review rather than changing unrelated admin code.

For manual startup, set those local values, apply the repository's existing migrations, then seed:

```sh
npm run db:migrate
node tools/player-experience-v3-preview/seed.mjs
```

Build and start the application with the same environment:

```sh
npm exec next -- build --webpack --debug-build-paths 'app/page.tsx,app/players/[id]/page.tsx,app/players/[id]/achievements/page.tsx,app/players/[id]/trophies/page.tsx,app/players/[id]/trophies/[format]/page.tsx,app/players/[id]/results/page.tsx,app/tournaments/page.tsx,app/tournaments/[id]/page.tsx,app/teams/page.tsx,app/teams/[id]/page.tsx,app/dealer/page.tsx,app/academy/page.tsx,app/leaderboard/page.tsx,app/faq/page.tsx,app/qualifications/[slug]/page.tsx,app/api/**/route.ts'
npm run start -- --hostname 127.0.0.1 --port 3043
```

Open `http://127.0.0.1:3043`. The browser-side local preview controller is provided by Playwright, not by an application route; it switches synthetic signed sessions, Home/profile targets, and the local `seasonal_appearance` setting. The synthetic identities are printed by `seed.mjs`. For an own profile, sign in as the selected account. For the visitor scenario, sign in as `v3_visitor` and open the collector profile. The controller writes only to the dedicated disposable `reraise_v3_2` database.

`DATABASE_PROVIDER=postgres` keeps this preview on PostgreSQL. Winter presentation uses local database settings and is independent of the synthetic account fixtures. All session signing keys and external-service values are synthetic local-only placeholders.

## Screenshots and checks

The checked-in screenshot inventory has `screenshots/before/` and `screenshots/after/`. Each contains actual authenticated Home and Profile captures for five scenarios (`newbie`, `empty`, `veteran`, `collector`, `visitor`) at 360, 390, 430 and 1440 px. The `visitor` scenario authenticates as the visitor while viewing the collector profile. Names are `<scenario>-<home|profile>-<width>.png`.

For Owner Feedback 1, use the smaller `screenshots/feedback-1/` set. `before/` shows the previous compact production welcome card; `after/` shows the revised compact card. It includes collector Home at 360/390/430 px and Home/Profile at 390 px for empty, newbie and collector accounts. Card heights are measured from the actual authenticated route: empty/newbie 82 px before → 74 px after; collector 93 px before → 82 px after. The measurements match at 360, 390 and 430 px. The updated card has no KPI values or achievement count; award artwork appears only when earned/selected items exist.

Focused QA on this feedback: TypeScript, four related Vitest files (15 tests), production build, authenticated Home/profile/browser action checks, and viewport overflow/broken-image checks. Scoped lint reports the same three pre-existing Home warnings as the baseline: unused `seasonTitle`, the `updateActiveTournamentIndex` effect dependency, and the avatar `<img>` warning. No lint rules are disabled and this change adds no warning category.

To recapture after the app is running (the default remains the broader existing matrix; `PREVIEW_WIDTHS` and `PREVIEW_ROUTES` select a focused set):

```sh
SESSION_SECRET=v3-local-only-session-secret PREVIEW_BASE_URL=http://127.0.0.1:3036 PREVIEW_SCENARIO=collector node tools/player-experience-v3-preview/capture.mjs
SESSION_SECRET=v3-local-only-session-secret PREVIEW_BASE_URL=http://127.0.0.1:3036 node tools/player-experience-v3-preview/interactive-qa.mjs
```

`capture.mjs` measures the real document and body widths and checks every final DOM image for a failed load. It also fails on local server errors other than missing legacy artwork that the existing tournament/result components replace with their text fallback. `interactive-qa.mjs` verifies the signed synthetic session, profile ownership controls, navigation, enabled registration, and the post-registration state. Focused Vitest coverage is run separately for profile composition, logout, follow, teams, results, trophy aggregation, and tournament card/artwork components.

Stop the Next server and disposable PostgreSQL cluster after review. Deleting the temporary cluster is safe only when it is the dedicated V3 preview cluster created for this review.
