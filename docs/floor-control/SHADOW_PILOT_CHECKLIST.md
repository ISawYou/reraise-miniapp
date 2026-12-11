# Shadow pilot checklist — Phase 1

This is a synthetic rehearsal only. It does not authorize a live tournament workflow. Shadow stays OFF by default; enabling it requires separate approval after schema and runtime release verification.

## Before the session

- Kirill and the club administrator agree on a short test window and one person operating the screen.
- Confirm the reviewed runtime is deployed only after migration 0051 was applied and verified. Keep `RERAISE_SHADOW_FLOOR_ENABLED=false` until separate pilot approval.
- Open `/admin/floor-control/shadow` using a Super Admin account. A non-admin must be denied.
- Confirm the screen is labelled TEST / SHADOW. Do not enter real player names, account IDs, tournament IDs, registrations, or other personal data.
- Create a new synthetic session and confirm five tables and 46 standard seats. The configured permanent 10-seat table should be visible.

## Rehearse a 45-player field

1. Add 45 synthetic participants. Use only generated TEST Player names.
2. Simulate arrivals in a known order. Confirm each queue ticket remains attached to its participant and queue position follows arrival order.
3. Add the four optional tenth seats on the other initial tables. Confirm capacity is 50; add another table and confirm the table number is unique and seats are available.
4. Queue several participants in a different order from their arrivals. Confirm the FIFO head still follows arrival sequence and the ticket numbers do not change.
5. Explicitly seat the queue head. Confirm no other participant moves automatically.
6. Explicitly move one seated participant, swap two seated participants, then release a seat. Refresh the session and verify each persisted state and the event history.
7. Archive the synthetic session. Confirm it becomes read-only and a later mutation is rejected.

## Stop conditions

- Stop immediately if a screen contains a real tournament/player record, the TEST / SHADOW boundary is unclear, or any action appears to affect the live tournament console.
- If a request times out or returns an unknown result, do not issue a new command. Use only the displayed retry for that exact command, or reload the canonical session if the UI directs you to do so.
- If the app is stale/offline, leave mutations blocked. Reconnect and verify the refreshed session before continuing.
- Stop and capture the session ID, displayed revision, command/event sequence, and error text for engineering review if state or queue order is inconsistent. Do not try to repair the session through direct database edits.
- At the end, archive the session. The owner/operator separately confirms the server flag is OFF again; do not infer that archiving disables the feature.

## Release order and boundaries

1. Review and merge documentation PR #50. Every push to main starts the normal automatic application deployment; wait for its result before continuing.
2. Create and review a schema-only PR containing exactly `0051_floor_shadow_core.sql`, `0051_snapshot.json`, and `_journal.json`. Verify the 0000–0050 journal prefix and SQL hashes are unchanged. Merging this additive, runtime-unused schema starts the normal app deployment; let it finish with the old runtime.
3. After the schema merge, run the existing Production Migrations workflow from verified main with its required confirmation. Require a verified backup, unchanged historical hashes, successful 0051 application, complete migration chain, and healthy application/database. Stop on any mismatch.
4. Only after migration verification, retarget PR #51 to main. Its migration files must match main exactly and disappear from the runtime diff. Re-run exact-head CI and review the runtime-only diff.
5. Merge the runtime PR only after separate release approval. Main pushes automatically deploy, so do not dispatch a second deployment. Keep the server flag OFF (`false` or unset) through merge and deployment.
6. For a separately approved synthetic pilot only, set `RERAISE_SHADOW_FLOOR_ENABLED=true` in the VPS app environment. Confirm main/deployed SHA and immutable image are unchanged, render the compose config, then recreate the app using that same image. Verify the running container environment is exactly `true`, health is good, and access is limited to Super Admin. Do not start until these checks pass.
7. End the pilot by archiving the synthetic session, setting the flag to `false`, recreating the app with the same image, verifying the running value is `false`, and confirming Shadow access is disabled. Capture evidence and stop if any real tournament/player data appears.

Phase 1 has no LIVE mode, canonical roster integration, automatic seating moves, printing, or Phase 2 functionality.

## Server flag readback and safe shutdown

The production compose mapping is server-only and defaults to `false`. Never print the full environment because it contains secrets. After separate activation approval, use the approved VPS operations channel to set the host app environment. Substitute the currently verified GHCR SHA image in place of `<immutable-image>`:

```sh
RERAISE_IMAGE=<immutable-image> docker compose -f docker-compose.yml config --format json | jq -r '.services.app.environment.RERAISE_SHADOW_FLOOR_ENABLED'
# Proceed only if this prints exactly: true
RERAISE_IMAGE=<immutable-image> docker compose -f docker-compose.yml up -d --no-deps app
docker inspect re-raise --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^RERAISE_SHADOW_FLOOR_ENABLED='
curl --fail https://re-raise.ru/api/health
```

After the pilot, set the host value to `false` (or remove it; compose defaults to `false`), then repeat the same pinned-image config/readback/recreate/health sequence. Proceed only when the rendered and running values both show `false`; confirm the Shadow route/UI is disabled. If any readback or health check fails, stop and do not retry mutations.

## Rollback boundaries

- If schema migration 0051 fails or its verification differs, stop before runtime merge/deploy. Keep the existing application running; do not manually undo PostgreSQL DDL or restore the database.
- Migration 0051 is additive. If runtime deployment fails after the migration, use only the existing verified application-image rollback procedure and the previous immutable GHCR image. Keep the additive schema in place; do not downgrade or restore PostgreSQL.
- Keep `RERAISE_SHADOW_FLOOR_ENABLED=false` during rollback and verify application/database health before any later retry.
