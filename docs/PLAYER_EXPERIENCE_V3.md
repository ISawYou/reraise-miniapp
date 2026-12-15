# Player Experience V3

This branch implements the approved combined direction on the real Home and
player profile routes. Home keeps upcoming tournaments immediately after the
compact player card. The profile keeps the existing own/visitor actions,
achievement editor, team tools, result history and logout contract.

## Personal showcase storage

Featured achievements continue to use the existing `player_featured_achievements`
setting and its current three-item limit. Trophy selection is intentionally not
presented as an account preference yet. Until persistence is approved, the
profile and Home show up to three earned formats in the repository's stable
wins-first order.

Minimal future persistence proposal (not implemented): add a separate
`player_featured_trophies` row keyed by `player_id`, with a JSON array of at
most three canonical trophy slugs. A future migration should enforce array
shape and length; repository writes should accept only formats the player has
actually earned and require the authenticated player to match the row owner.
Own and public profile reads may return the saved slugs, while the current
deterministic wins-first ordering remains the fallback for players without a
saved choice. This avoids mixing the trophy preference into achievement
storage and does not change result or award derivation.

## Progression boundary

The layout leaves room for a future progression module, but no XP, level,
progress, reward economy or championship award values are rendered or derived.
Any such work needs a separately approved product contract and data source.

## Local owner preview

The preview helper uses a disposable PostgreSQL cluster, synthetic player IDs,
and locally signed web sessions. It serves the actual Next.js Home and profile
routes. It does not expose a preview route in the application and must not be
configured with production credentials or data. See
`tools/player-experience-v3-preview/README.md`.
