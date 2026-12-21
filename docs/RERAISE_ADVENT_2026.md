# RERAISE ADVENT 2026

## Campaign and publication

The campaign has eight doors for 23–30 December 2026, using `Europe/Moscow`. It is OFF by default. The initial configuration contains only unpublished drafts: day 23 points to `/wrapped/2026`, days 24–29 have no gift content, and day 30 is the proposed RERAISE 2026 memorial trophy. No draft is published by migration or seed data. An administrator must review and explicitly publish each day. The campaign accepts claims until 1 January 2027 at 00:00 Moscow time (exclusive). Missed published doors remain claimable; already opened gifts can be replayed.

Supported content types are Wrapped link, memorial trophy, collectible, personal information card, club announcement, and festive message. URLs and artwork must be local application paths. The implementation does not invent marketing gifts or duplicate annual statistics from Wrapped.

The memorial trophy checks for at least one result joined to a canonical tournament whose status is `completed`, with tournament start time inside the 2026 calendar year in Moscow time. Ineligible players receive a durable opened receipt with `rewardGranted: false`; no tournament victory or existing trophy row is fabricated. The distinct memorial item code is `reraise-2026-memorial`.

## Admin setup

Open **Админка → Настройки → Адвент RERAISE 2026**, or `/admin/advent/2026`. The campaign master switch starts OFF. Select a door, edit the title, description, local image path, content type, URL/item code/message, then save the draft. Review the rendered preview and explicitly publish the door. A published door requires a non-empty title and content appropriate to its type. Day 23 uses `/wrapped/2026`. Review the claim counts and recent immutable claim/audit history in the same page.

The `/api/admin/advent/2026` endpoint checks the existing server-side admin role. Player requests use the normal authenticated session. A development-only `?date=YYYY-MM-DD` override is accepted only for an authenticated admin while `NODE_ENV=development`; production ignores it.

## Persistence and migration order

Configuration is stored under the existing `app_settings` key `reraise_advent_2026`. Claims and administrative audit entries use two small additive tables. A claim is unique per player and door; its reward JSON is an immutable snapshot, and concurrent opens serialize into one receipt. Campaign edits cannot change gifts already issued.

This branch is based on the PKO correction candidate because that candidate owns migration 0053. Advent is migration **0054**, and its journal entry follows 0053. The Advent migration only creates `advent_2026_claims` and `advent_2026_admin_audit`; it does not alter PKO, tournament, rating, result, achievement, or existing trophy schemas. After PR #89 is released, retarget this PR to `main` and verify the journal remains 0052 → 0053 → 0054 before release.

## Local owner preview

Use a disposable PostgreSQL database only. Apply migrations, create a synthetic admin/player, sign in with the repository's synthetic session helper, enable the campaign and publish only the test doors you want to inspect. The player route is `/advent/2026`; admin editing is `/admin/advent/2026`. Set a local test date in the admin preview control to inspect the eight date states. Do not copy fixture rows into production.

The verification workflow applies migrations to disposable PostgreSQL, runs the durable-claim integration tests, focused unit/API tests, TypeScript, scoped lint and production build. It captures authenticated browser screenshots with synthetic accounts and uploads them as workflow artifacts.

## Rollback

To hide the campaign immediately, set the admin master switch OFF. This keeps claim history and issued snapshots intact. To roll back the code, revert the Advent PR; the two additive tables may remain unused. No destructive down migration is provided because it would delete player claim history. The feature can be removed after the campaign without removing the durable record.

## Owner decisions still needed

- Approve the actual gifts and copy for 24–29 December; those doors remain unpublished until then.
- Confirm Wrapped is released and its player route is available before publishing day 23.
- Approve the memorial trophy artwork and whether the specified finalized-result eligibility is the desired qualification rule.
- Approve public campaign activation and the publication schedule. Code and migration defaults remain OFF/unpublished.
