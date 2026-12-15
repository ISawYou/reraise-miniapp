# Player progression V1 — discovery concept

**Status:** exploration only. No level, XP, reward, database, or production UI behavior is implemented or approved by this document.

## Product purpose

A permanent level could communicate a player's long-term participation in the sporting community. It should complement, not replace, the current-season rating: seasonal rating answers “how am I doing this season?”, while a permanent level would answer “what sporting history has this account accumulated?”. Rating remains the competitive measure and continues to follow its existing rules and season reset. A future level must not imply a verified skill rank unless the owner explicitly chooses that meaning.

Progression should recognize sporting milestones and improvement, not payment or repeated volume. XP must never be granted for entry fees, re-entries, add-ons, purchases, time spent, hands/rounds played, or repeated attendance. Avoid a daily-play streak or any mechanic that pressures players to play more often. Monetary loyalty is outside this concept.

## Current data and constraints

The current PostgreSQL model already has a canonical player/tournament result row, unique on `(tournament_id, player_id)`. Completed results include placement, knockouts, re-entries, add-ons, arrival state, and the rating points frozen at completion; some historical arrival and rating-breakdown values are nullable. Tournament rows carry completion state, format, season, and version metadata. Existing achievement progress is stored separately and its definitions and thresholds are in the achievement configuration.

This makes completed canonical results and existing earned achievements possible future read sources. It does **not** make every field a safe XP source. In particular, do not reinterpret or recompute rating points, and do not count re-entries, add-ons, or attendance volume as XP. Legacy rows with missing values need a declared policy before any historical derivation. This discovery used repository code and schema only; production data was not queried or changed.

Account merges already reconcile conflicting historical result rows explicitly. Any future progression must derive from the reconciled canonical history or source events, not add the two accounts' aggregate XP totals. Otherwise a merged result could be counted twice.

## Candidate sporting signals

These are options for owner review, not an approved award table:

| Candidate signal | Guardrail |
| --- | --- |
| First-time completion of a non-volume achievement milestone | Award once per achievement key; exclude pure attendance/entry-count milestones unless separately approved. |
| A verified personal-best finish or performance milestone | Define the exact comparable field and tie behavior; do not modify the rating formula. |
| A format-specific sporting milestone | Award once per format/key; avoid rewarding simply entering more formats. |
| A season-end sporting distinction | Use an immutable season result and an explicit owner-approved cutoff; do not award for spending. |

Every source needs a stable event identity, an explicit eligibility rule, and a correction/reversal policy. No signal should reward purchases, higher stakes, or extra paid entries. Even a result-based reward may indirectly favor frequent play; cap milestones and review that effect before approval.

## Level curve and titles

An illustrative curve for discussion is `XP required to reach level L = 80 × (L − 1) + 20 × (L − 1)²`. It starts with approachable early milestones and widens later gaps. It is not tuned against player history and is not an approved economy. A second option is a small number of fixed milestone bands with no visible numeric XP, which is easier to explain and less likely to invite grind behavior.

Titles should be neutral community labels, not poker-skill certifications. Example placeholder bands might be “Участник клуба”, “Игрок клуба”, and “Ветеран клуба”. Names, number of levels, curve, caps, and whether progress is public all require owner approval. Do not show a fabricated value or progress bar on real routes.

## Historical calculation and corrections

Before a future launch, choose and publish a baseline date and a deterministic derivation version. A backfill should include only eligible canonical completed results and explicitly approved achievement events. It must define how null `arrived`, incomplete legacy records, ties, cancelled tournaments, duplicated imports, and amended results are handled. Missing evidence should not be guessed into XP.

Prefer an append-only ledger keyed by a unique source-event identity (for example, source type + canonical result/achievement ID + rule version) over repeatedly incrementing a mutable total. A correction should create an auditable reversal and, if eligible, a replacement event. A rebuild from the ledger should reproduce the same balance. These are future architecture considerations only; this branch creates no table or migration.

For account merges, reconcile canonical source records first, then re-derive or reconcile ledger entries by source identity. Never sum balances blindly. A ledger entry should retain the originating player, event, rule version, timestamp, and reversal link so the merge remains explainable.

## UI and future personalization

If approved, keep level visually secondary to the seasonal rating. A small permanent-level marker could appear beside the profile identity and in the full profile; Home should remain tournament-first. The level screen should explain what counts and link to earned milestones without presenting a financial reward balance.

Cosmetics, if later introduced, should be optional expression independent of competitive score. They must not be sold as a way to increase XP or rating. Existing achievement art, trophy medals, and any future skins should retain their own identities rather than being recolored as one generic progression badge. User-selected profile cosmetics would need explicit persistence, ownership, validation, and account-merge semantics before implementation.

## Bounded public product research

Research was limited to publicly accessible pages and materials. No authentication was bypassed, and no inaccessible interface was inferred.

- [The Sterling](https://thesterling.ru/) did not expose a readable player interface in this review environment. It remains the owner's priority reference; no visual conclusions are claimed.
- [Doyle Poker](https://doylepoker.ru/) publicly describes a tournament-first app with rating, player profiles, achievement medals, and history. Public profile and achievement previews are linked from the site ([profile image](https://doylepoker.ru/app-screens/profile.webp), [achievement image](https://doylepoker.ru/app-screens/achievements.webp)). These support only the broad product pattern, not a claim that its authenticated UI was fully inspected.
- [SportPoker support](https://sportpoker.app/support) and its [sports-poker rating guide](https://sportpoker.app/baza-znaniy/reyting-sportivnogo-pokera) distinguish season rating from retained prior-season history. This supports keeping any permanent progression concept separate from the seasonal competitive measure.
- [SPB Poker Club](https://spb-poker-club.ru/) exposes public club/product information, while its embedded player application did not load in this environment. No player-screen visual findings are claimed.
- The [PokerStack sports-poker App Store listing](https://apps.apple.com/ru/app/pokerstack/id6759855068) publicly describes tournament, rating, history, statistics, and achievement features. Store screenshot assets were not readable by the available browser, so this is not treated as screenshot-level UI review.

The useful shared product pattern is the separation of current competition, personal history, and collectible recognition. This proposal keeps those concepts distinct and does not copy another product's brand or artwork.

## Decision gates before implementation

1. Owner chooses the purpose and public/private visibility of a permanent level.
2. Owner approves eligible sporting signals and explicitly excludes volume/payment incentives.
3. Product and data owners approve legacy eligibility, baseline, correction, and account-merge rules.
4. UX approves the level label and placement without displacing Home tournaments or seasonal rating.
5. Only then should a separate implementation proposal define persistence and any migration. This discovery branch implements none of those changes.
