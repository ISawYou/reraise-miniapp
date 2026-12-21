# RERAISE ADVENT 2026

## Campaign and publication

The campaign has eight doors for 23–30 December 2026, using `Europe/Moscow`. It is OFF by default. The initial configuration contains only unpublished drafts: day 23 points to `/wrapped/2026`, days 24–29 have no gift content, and day 30 is the proposed RERAISE 2026 memorial trophy. No draft is published by migration or seed data. An administrator must review and explicitly publish each day. The campaign accepts claims until 1 January 2027 at 00:00 Moscow time (exclusive). Missed published doors remain claimable; already opened gifts can be replayed.

Supported content types are Wrapped link, memorial trophy, collectible, personal information card, club announcement, and festive message. URLs and artwork must be local application paths. The implementation does not invent marketing gifts or duplicate annual statistics from Wrapped.

The memorial trophy uses the Wrapped participation rule: a canonical player must have a result in a completed tournament whose start time falls in calendar 2026 in Moscow time, and `arrived=true`, or (for legacy rows only) `arrived IS NULL` with positive frozen rating points. Blocked and merged-away player rows are excluded. Ineligible players receive a durable opened receipt with `rewardGranted: false`; no tournament victory or existing trophy row is fabricated. The distinct memorial item code is `reraise-2026-memorial`.

If the door was opened before an eligible result was finalized or corrected, the same receipt is promoted on repeat-open or profile trophy-summary read. A conditional update keeps the award idempotent and preserves the original claim. Once granted, the memorial award is durable and is not withdrawn by a later correction. The profile's existing award showcase displays memorial awards separately from tournament-format victory medals. This uses the Advent claim as its source of truth and does not add a generic achievement or trophy-victory row.

## Admin setup

Open **Админка → Настройки → Адвент RERAISE 2026**, or `/admin/advent/2026`. The campaign master switch starts OFF. Select a door, edit the title, description, local image path, content type, URL/item code/message, then save the draft. Review the rendered preview and explicitly publish the door. A published door requires a non-empty title and content appropriate to its type. Day 23 uses `/wrapped/2026`. Review the claim counts and recent immutable claim/audit history in the same page.

The `/api/admin/advent/2026` endpoint checks the existing server-side admin role. Player requests use the normal authenticated session. A development-only `previewAt` query can simulate calendar display and claims only for an authenticated admin while `NODE_ENV=development`; production ignores it and always uses server wall time. This supports a complete local synthetic gift opening without a production clock bypass.

## Wrapped authentication contract

The Wrapped API contract is `GET /api/wrapped/2026` with the existing `reraise_session` cookie. It does not consume Telegram initData headers directly. Before probing Wrapped from Telegram, Advent posts the signed initData to the existing `/api/auth/telegram/mini-app-session` endpoint with credentials included, then requests the Wrapped API with the cookie. Web users use their existing cookie. If session exchange fails, or the Wrapped API returns unavailable/unauthorized, Advent stays on the gift screen and shows a retry-later fallback. PR #91 remains untouched.

## Persistence and migration order

Configuration is stored under the existing `app_settings` key `reraise_advent_2026`. Claims and administrative audit entries use two small additive tables. A claim is unique per player and door; its reward JSON is an immutable snapshot, and concurrent opens serialize into one receipt. Campaign edits cannot change gifts already issued.

This branch is based on the PKO correction candidate because that candidate owns migration 0053. Advent is migration **0054**, and its journal entry follows 0053. The Advent migration only creates `advent_2026_claims` and `advent_2026_admin_audit`; it does not alter PKO, tournament, rating, result, achievement, or existing trophy schemas. After PR #89 is released, retarget this PR to `main` and verify the journal remains 0052 → 0053 → 0054 before release.

## Local owner preview

Use a disposable PostgreSQL database only. Apply migrations, seed synthetic accounts, then run `tests/advent-2026/prepare-preview.mjs` with `DATABASE_URL` set to that database. Sign in with the synthetic admin session used by the preview scripts. The player route is `/advent/2026`; admin editing is `/admin/advent/2026`. Open `/advent/2026?previewAt=2026-12-24T12:00:00%2B03:00` in local development and open door 24 to test a complete claim/replay. The local fixture publishes a synthetic door 24; campaign defaults remain unaffected. Do not copy fixture rows into production.

The verification workflow applies migrations to disposable PostgreSQL, runs the durable-claim integration tests, focused unit/API tests, TypeScript, scoped lint and production build. It captures authenticated browser screenshots with synthetic accounts and uploads them as workflow artifacts.

## Rollback

To hide the campaign immediately, set the admin master switch OFF. This keeps claim history and issued snapshots intact. To roll back the code, revert the Advent PR; the two additive tables may remain unused. No destructive down migration is provided because it would delete player claim history. The feature can be removed after the campaign without removing the durable record.

## Owner decisions still needed

- Approve the actual gifts and copy for 24–29 December; those doors remain unpublished until then.
- Confirm Wrapped is released and its player route is available before publishing day 23.
- Approve the memorial trophy artwork and whether the specified finalized-result eligibility is the desired qualification rule.
- Approve public campaign activation and the publication schedule. Code and migration defaults remain OFF/unpublished.
