# Tournament trophy collection implementation plan

This plan describes a future player-facing implementation only. The current PR remains a static design and asset preview. No routes, award logic, persistence, levels, XP, loyalty features, migrations, or production configuration are added here.

## Product boundary

- Tournament victory trophies are a collection of 14 format-specific collectibles. Existing achievements remain a separate system with unchanged artwork, thresholds, categories, and presentation.
- The championship cup is a distinct special award and does not become a fifteenth tournament format.
- Every trophy has the same earned and locked asset. Locked presentation is muted enough to show state while keeping the medal recognizable.
- Tournament card artwork remains the tournament card artwork. Medal PNGs are separate assets based on each format’s identity.
- Collection counts and histories must come from the established completed tournament result source. Confirm the canonical winner field and format key with existing result code before implementation; do not create or infer new award rules.

## Player profile placement

1. Keep the existing achievements entry and current profile hierarchy intact.
2. Add a separate “Трофеи турниров” entry in the profile achievements/results area, with a total victories summary and a small set of earned format medals.
3. Use the same profile presentation for the signed-in player and visitors viewing a public player profile. Preserve current profile visibility rules.
4. Link the entry to that player’s collection. Do not mix trophy counts into achievement counts or profile XP.

## Collection screen

1. Show all 14 formats in a stable order with the matching mobile derivative, format name, and victory count.
2. Make earned and locked states distinguishable with the medal art still readable when locked. The championship trophy receives a separate, higher-tier panel.
3. Tapping any format opens its history, including formats with no wins; an empty history explains the locked state.
4. Use the public profile identity for the collection owner and preserve navigation back to the profile.
5. Load only mobile derivatives in list/profile contexts. Keep the high-resolution originals for detail previews and future production export.

## Individual victory history

1. For a selected format, list the player’s completed first-place events from the existing result source, newest first.
2. Each row shows event title, date, and placement, and links to the existing tournament/result detail when visibility permits.
3. Empty history shows zero victories and the locked medal; it does not fabricate a record.
4. The championship title appears in its special area and is not double-counted in a format total unless the owner explicitly defines a different reporting rule.

## Delivery phases

1. **Data mapping:** confirm existing result fields, completed status, winner/place meaning, format keys, public profile access rules, and championship result source. Document any missing source before implementation.
2. **Read-only aggregation:** derive per-player format totals and event histories from existing completed results. No new reward rules, storage tables, or migrations.
3. **Profile and collection UI:** implement separate profile entry and all-format collection using the approved mobile derivatives; reuse existing navigation and typography components.
4. **History details:** add per-format history views and empty/locked states; link to existing result details.
5. **Verification:** test owner and visitor profiles, all 14 formats, zero-win histories, special championship distinction, achievement separation, responsive layouts, and original tournament artwork integrity.

## Open decisions before implementation

- Qualification Final’s configured tournament artwork path currently returns 404. The medal concept is independently drawn from format semantics; repair or approve the tournament artwork separately.
- Confirm whether the championship cup represents one named championship, multiple championship titles, or a single special category before deriving a count.
- Confirm the canonical winner field and whether ties or voided/cancelled events count. This plan intentionally sets no such rule.
- Approve medal crop/scale and locked-state contrast from the attached real-browser mobile captures before applying these assets to production routes.
