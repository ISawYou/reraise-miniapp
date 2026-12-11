# Shadow pilot checklist — Phase 1

This is a synthetic rehearsal only. It does not authorize a live tournament workflow. Shadow stays OFF by default; enabling it requires separate approval after PR review and release verification.

## Before the session

- Kirill and the club administrator agree on a short test window and one person operating the screen.
- Confirm the deployed build is the reviewed Phase 1 candidate and the server flag is explicitly enabled only for the approved Shadow window.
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

1. Review and merge documentation PR #50.
2. Review and merge the schema/runtime PR #51 only after the updated base and all exact-head checks pass.
3. Separately approve and run the existing production migration workflow for additive migration 0051; verify backup, migration prefix/hashes, 0051 and application/database health.
4. Deploy the runtime only after migration verification. Keep the Shadow flag OFF.
5. Obtain separate owner approval for one controlled synthetic Shadow pilot, enable the flag only for its approved window, then turn it OFF and verify.

Phase 1 has no LIVE mode, canonical roster integration, automatic seating moves, printing, or Phase 2 functionality.
