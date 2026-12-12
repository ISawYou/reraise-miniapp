# Legacy infrastructure cleanup

## In-repository changes

This cleanup makes the current VPS architecture explicit and removes
application/runtime dependencies on retired Vercel and Supabase infrastructure.
The source-of-truth Graphify graph available during the audit was generated on
2026-11-11; it showed repository factories and the tournament page's hosted
Realtime subscriptions. Each dependency was verified against source on the
cleanup branch before it was changed.

| Area | Cleanup |
|---|---|
| Database repositories | Removed Supabase implementations and instantiated PostgreSQL repositories directly. Repository interfaces and domain behavior remain in place. |
| Direct client use | Removed the tournament page's hosted Realtime client and replaced it with bounded refresh-on-focus/visibility and 10-second polling. Home already uses PostgreSQL-backed refresh. |
| Avatar storage | Kept `LocalAvatarStorageRepository`, local URL behavior, and the persistent Compose bind mount unchanged. Kept the one-shot remote-avatar URL migration utility; it reads/writes PostgreSQL and downloads existing image URLs without provider credentials. |
| SDK and backfill tools | Removed `@supabase/supabase-js`, its lockfile entries, and SDK-dependent Supabase-to-PostgreSQL / Telegram-avatar scripts. Their completed cutover evidence remains in Git history and historical migration reports. |
| Build and Compose | Removed Supabase Docker build args, environment variables, runtime requirements, and CI secret gates. Production image builds do not need PostgreSQL or retired provider credentials. |
| CI | Removed placeholder Supabase URL/key values from workflows and tests. The new verification workflow explicitly checks the retired variables are unset. |
| Vercel assets | Removed the unused Vercel SVG and ignore/config references. There is no active Vercel project configuration in the repository. |
| Current docs | Rewrote README, project instructions, architecture, repository-layer, and architecture-rule documents for the VPS/PostgreSQL topology. Old migration/audit reports are retained as historical evidence. |

`DATABASE_PROVIDER=postgres` remains in production Compose and operational
workflows as a deployment invariant; it no longer selects a provider or
fallback implementation. Other service integrations (Telegram, Resend, Google
Sheets, Poker Clock, and Finance) are unchanged.

Published `lib/db/migrations/` files and snapshots are unchanged. No production
data, VPS configuration, external resource, or shared service was modified.

## External cleanup checklist

Do not perform these deletions until the replacement release is merged,
deployed, and verified in production.

- [ ] Confirm deployed image SHA and public `/api/health` after release.
- [ ] Confirm email OTP, Telegram Mini App login, account linking, player IDs,
  and PostgreSQL operations work on the deployed image.
- [ ] Confirm avatar files are present in local persistent storage and active
  player avatar URLs do not depend on the retired storage host.
- [ ] Confirm production Compose and the running container no longer require
  the legacy variables.
- [ ] Remove GitHub Actions/repository/environment secrets
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and
  `SUPABASE_SERVICE_ROLE_KEY` after confirming no workflow uses them.
- [ ] Disable/delete the retired Vercel project, its deployment hooks, domains,
  environment variables, and connected repository integration.
- [ ] Retire the Supabase project/service configuration only after avatar and
  identity/data verification is complete and any required backups are retained.
- [ ] Review GitHub repository variables, organization/environment settings,
  bot/webhook menus, DNS, Nginx routing, and any external scheduled jobs for
  references to the retired project. Do not edit VPS/Nginx settings as part of
  this code cleanup.
- [ ] Record the external deletion date and final verification evidence in the
  release/incident audit trail.
