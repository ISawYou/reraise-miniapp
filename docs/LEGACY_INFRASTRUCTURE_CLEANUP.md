# Legacy infrastructure cleanup

## In-repository changes

This cleanup makes the current VPS architecture explicit and removes
application/runtime dependencies on retired Vercel and Supabase infrastructure.
Graphify was not available in the isolated maintenance environment for this
final pass. The dependency inventory was checked against current source,
workflow, package and deployment files.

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

### Read-only production storage audit (2026-12-15)

The owner authorized one bounded, read-only SSH audit. PostgreSQL reads used a
read-only transaction with a 10-second `statement_timeout`; file checks used
the running container's actual bind mount `/opt/reraise/storage` →
`/app/public/storage`. The report contains aggregates only:

- 355 unique persistent URL paths; 398 files are present in persistent storage.
- `missing=0`, `outside_storage=0`, `retired_refs=0`.
- The paths cover 341 custom player avatars, 6 team avatars, 1 activity image,
  and 7 persisted tournament artwork URLs. Tournament and achievement artwork
  references shipped as static assets were checked against paths in the running
  image (4 tournament originals, 4 derivatives, 12 achievement visuals).
- 504 external Telegram avatar references remain Telegram CDN URLs; they do
  not reference Supabase or Vercel storage.

No database, file, container or server setting was changed.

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
