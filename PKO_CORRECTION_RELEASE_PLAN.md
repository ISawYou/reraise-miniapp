# PKO append-only recipient correction

## Behavior

The immutable `entry`, `knockout`, and finish events remain untouched. An admin correction is a new audited `correct_knockouts` ledger event with a reason and one or more explicit historical KO share replacements. Replay applies each replacement at the original KO position, then replays all later entries, re-entries, knockouts, and winner payout.

The planner preserves independent earlier corrections. It recalculates later single-recipient KO totals when the eliminated entry's bounty changes. It blocks a dependent split KO when its allocation no longer matches, and blocks an already-corrected dependent KO that would need a new total. The admin must resolve that case in a reviewed combined correction. Odd-point shares use the existing floor/ceil rule. No historical completed tournament is recalculated by this feature.

The admin PKO history provides **Исправить получателя нокаута**. It shows the historical eligible recipients, requires a reason, previews every affected KO, player PKO-point deltas, and bounty conservation, then requires explicit confirmation before append. The server independently checks role, event shape, expected revision, event idempotency, and full replay while holding the tournament row lock.

## Migration and compatibility

Migration `0053_pko_knockout_corrections.sql` only extends the JSON event-kind constraint. SQL migration files `0000–0052` are unchanged. Existing six-point events remain readable and correctable; ten-point events retain their versioned starting bounty. The CI job runs the complete migration chain on disposable PostgreSQL, verifies it applies only once, and runs repository transactions against that database.

Do not append a correction until the runtime and migration are both deployed. After the first `correct_knockouts` event is recorded, an image whose parser predates this event kind cannot safely read the ledger; rollback must use a correction-aware image or a forward fix.

## Release and one-tournament correction plan

1. Before release, create and verify a fresh PostgreSQL backup using the canonical production backup workflow. Confirm the durable rollback image/config pair, free shared production lock, healthy app and database, and no competing writes.
2. Merge/deploy only after independent review and exact-head CI. Apply additive migration 0053 through the standard Production Migrations workflow. Verify the migration chain and application health. No ledger correction is written during this stage.
3. Before correcting a tournament, take a fresh verified backup. Under the normal tournament write lock, reread the entire current ledger and revision. Compare the selected event and every previewed dependent event with the approved plan; stop if anything changed.
4. Submit one append-only correction event using the freshly read expected revision and a new unique event ID. The standard repository transaction locks the tournament, rechecks the revision and admin role, replays the full stream, inserts one event and audit actor, or rolls back without partial writes.
5. Read back the ledger and replay. Verify all original entry and elimination facts, exact corrected shares, one audit event, no duplicate awards, and `created = distributed + outstanding`. Review the normal completion preview before any separate approval to finish the tournament or write official rating results.

## Rollback

Before a correction event is appended, restore the saved compatible image and Compose pair through the documented production rollback workflow; migration 0053 is additive and does not change existing event payloads. After a correction event is appended, do not roll back to a parser that does not understand it. Keep the current correction-aware image as the rollback floor; if a regression occurs, deploy a forward-compatible fix, preserve the correction event, and replay for verification. Never delete or rewrite ledger events as rollback.

## Regression fixture and validation

`lib/__tests__/fixtures/pko-tournament-2026-12-18-anonymized.json` is a sanitized event-stream fixture from the real tournament. All entry/player/event IDs are pseudonyms. It retains 79 entry events, revision 157, the correction target at seq 75, the existing final KO at seq 157, and the expected corrected cascade. The fixture verifies entry/elimination preservation, PKO-point deltas, conservation, and a synthetic winner finish; it contains no account names or production UUIDs.

Focused unit, UI, migration, and real disposable-PostgreSQL repository checks run in `PKO Draft Verification`. These are CI/synthetic checks and do not write production data. Official Rating Engine v2 completion results remain a separate post-correction preview and approval gate.
