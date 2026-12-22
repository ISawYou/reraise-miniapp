# RERAISE ADVENT 2026

## Calendar and dates

The campaign is OFF by default and has nine date tiles, all on the Europe/Moscow calendar: 22 December is the RERAISE Wrapped link; 23–30 December are owner-configured gift days. December 30 also carries the separate RERAISE 2026 memorial profile award. Unpublished tiles stay number-only and closed, including after their dates. Missed published gifts remain claimable through 31 December 2026 23:59 Moscow time. The campaign has no seed publication or production gift data.

## Gift catalogue and rules

The admin catalogue supports free tea, free coffee, a free non-alcoholic drink, bar discounts of 10/20/30 percent, free initial entry, free re-entry, free add-on, and +5,000/+10,000 starting stack. Tournament benefits are persisted for planning but validation refuses to activate them; separate club-rule approval is required. No tournament engine, registration, add-on, result, rating, cashier or finance operation is called by Advent.

For each date, the owner configures the gift title, description/conditions, local image, active flag, weight, maximum issue quantity, estimated cost, maximum bar discount, validity days, event code, and daily estimated budget. Weights and budget are admin-entered and have no code defaults. Players have one free server-issued receipt per day with no paid retries or spend/result eligibility. The server draws only from active positive-weight gifts with remaining quantity and budget. If all options are exhausted, the door returns a clear unavailable response without recording a claim.

The issued reward JSON is an immutable snapshot, with a unique redemption code and expiry. Mutable status is stored separately as available/used/expired. Repeat open returns the same receipt. A locked claim transaction serializes quantity/budget checks. Staff confirmation is a conditional, audited status update; the player cannot use that endpoint. The code only records a club staff handoff; it does not apply or settle a discount. Estimated cost is a planning estimate, not accounting data. The admin view shows opens, issued/used counts, estimated issued/used cost, remaining caps, and remaining configured daily estimate.

## Memorial profile award

The day-30 profile award uses the canonical Wrapped participation rule: canonical, non-blocked player; tournament completed; Moscow-local tournament start is in 2026; and `arrived=true`, or legacy `arrived IS NULL` with positive frozen rating points. The existing claim gets a separate `memorial_award_granted` flag. If eligibility becomes true after the door receipt was created, profile read promotes the same claim; it never creates a tournament result or format victory. Once earned, the profile award stays earned. It remains shown in the profile memorial-awards block apart from tournament trophies and existing achievements.

## Admin and staff

Super-admins configure and publish days at `/admin/advent/2026`. Each ordinary date needs at least one active gift with positive weight to publish. The available tournament bonuses must stay inactive. The admin page is the only campaign editor. It also labels cost totals as estimates.

Staff use `/admin/advent/2026/issue` to search by player nickname or exact gift code, inspect the reward and expiry, and confirm a physical handoff. Only the existing `admin` or `operator` roles can call the narrow read/confirm endpoints. Operator access is separately allowlisted for these two routes; it grants no campaign editing or global admin capabilities. Redemptions are logged in the Advent audit table and a second use is rejected.

The admin master switch remains OFF in stored defaults. Publishing, enabling, and campaign timing still require owner action. No production config or gift values are committed.

## Telegram and Wrapped

The December 22 link targets `/wrapped/2026`. Wrapped API authentication is the existing `reraise_session` cookie. From Telegram Mini App, Advent exchanges signed initData through `/api/auth/telegram/mini-app-session` with credentials included before probing Wrapped. If exchange or Wrapped availability fails, Advent stays on the gift card and displays a fallback. PR #91 is not modified; this endpoint and cookie contract must remain valid there.

## Migration independence

Published `main` migrations 0000–0052 are unchanged. Advent owns migration **0053** and its snapshot parent is the existing 0052 snapshot. It creates Advent claims and audit tables only. PR #89 remains untouched and still has an unpublished migration numbered 0053. Before PR #89 can ship after Advent, its migration and snapshot/journal metadata must be adapted to migration **0054**, with its snapshot parent updated to Advent 0053; then its own exact-head chain must be revalidated. Advent must not include PR #89's PKO SQL or schema changes.

## Local synthetic preview

Use only a disposable PostgreSQL database. Apply migrations and seed the synthetic Player Experience accounts; then run `node tests/advent-2026/prepare-preview.mjs` with `DATABASE_URL` pointing to that disposable database. The script publishes synthetic day 24 and seeds opened Wrapped/memorial sample receipts. Run the local app and open `/advent/2026?previewAt=2026-12-24T12:00:00%2B03:00` as the synthetic admin. Open day 24 to test reveal, replay, code and history. `previewAt` affects display/claims only in local development for an authenticated admin; production always uses server wall time. Staff preview is `/admin/advent/2026/issue`, search `RR26-LOCAL804`. Never copy synthetic fixture rows to production.

Verification runs on disposable PostgreSQL and includes focused campaign/API/authorization tests, migration chain application, TypeScript, scoped lint, production build and authenticated screenshots for 360/390/430/1440 px. Artifacts are attached to the GitHub Actions run.

## Rollback

Set the admin master switch OFF to stop new claims while keeping receipts and redemption history. Revert the Advent code only if necessary; leave the additive tables in place so issued-card records are not deleted. No destructive down migration is provided.
