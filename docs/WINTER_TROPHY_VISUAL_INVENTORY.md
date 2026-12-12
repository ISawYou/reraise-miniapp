# Tournament trophy collection · visual inventory

Status: research and placement proposal only. No tournament awards, player levels, achievement changes, schema changes, or collection UI are implemented here.

## Tournament identities and artwork

The domain has 14 `TournamentType` values in `types/domain.ts`; `config/tournament-visuals.ts` is the canonical type-to-artwork map. Six formats currently have committed local artwork and matching 512px card derivatives:

| Format | Original | Card derivative |
| --- | --- | --- |
| Crazy Pineapple | `public/tournament-assets/pineapple.png` | `pineapple-card.png` |
| Bomb Pot | `bomb-pot.png` | `bomb-pot-card.png` |
| Boost Rating | `boost-rating.png` | `boost-rating-card.png` |
| Free-roll | `free-roll.png` | `free-roll-card.png` |
| Omaha / Hold’em Mix | `omaha-holdem-mix.png` | `omaha-holdem-mix-card.png` |
| Progressive Knockout | `progressive-knockout.png` | `progressive-knockout-card.png` |

The other eight domain types are Classic, Qualification Final, Phoenix, Deep Stack, Bounty, Boss Bounty, Win The Button, and Mystery Bounty. The default map names legacy PNG paths for them, but those files are not present in the checked-in `public/tournament-assets/` directory. They may be supplied by stored/admin-managed visual configuration at runtime; confirm the effective production URLs before a collection art pass. Classic and Qualification Final intentionally share the neutral Classic default path. Tournament visuals support configurable scale/offset/opacity and optional Home/list/profile geometry; collection artwork should reuse the resolved format identity and avoid making filename guesses.

The existing tournament visual component renders format artwork in a masked, non-interactive layer. Profile upcoming and result rows use compact tournament visuals, while Home and list cards have larger variants. These are useful sources for consistent format marks, but they are rectangular/card artwork rather than trophy medals. No dedicated per-format trophy medal assets currently exist.

## Achievement artwork and semantics

`config/achievements.ts` contains 36 achievement definitions organized into eight progression families (In Game, Triumphator, Player Path, ITM, Community, Terminator, Boss Hunter, and Streak), plus four individual Legendary achievements. `config/achievement-visuals.ts` maps 12 achievement visual keys and four tier-frame keys. Full-size, medium, and thumbnail PNGs are committed under `public/achievement-assets/`.

The tier frames are Bronze, Silver, Gold, and Diamond (the internal legacy key remains `platinum`). These frame assets visually denote achievement progression. Keep that language distinct from tournament-format victory medals: a tournament trophy should identify the format and the specific event win, not reuse an achievement tier or imply an XP/level system.

## Existing profile surfaces

- The profile hero contains avatar/edit controls, nickname, up to three featured achievements, and the player’s rank, points, tournament count, and knockouts.
- A separate Achievements card links to the full achievement page and summarizes earned family/legendary groups.
- “Последняя форма” shows recent completed tournament results with format artwork and links to the full results history at `/players/[id]/results`.
- The player’s tournament count and recent results already give a natural transition from identity to history; a collection should complement these surfaces rather than compete with the hero’s statistics.

## Placement proposal for owner review

Place a distinct “Трофеи турниров” collection entry near the existing Achievements card, below the profile hero and before the results history. Keep it a separate destination and visual system from Achievements. Its landing view can list every supported tournament format with its win count, then open a format-specific event list with event title and date. A format tile should use that format’s tournament artwork as its identity mark; a special championship/Main Event treatment can sit alongside the format marker when the source tournament carries an explicit championship signal.

The domain persists `tournament_type` on each tournament and `place` on each result, so historical result rows can be visually inspected against their related tournament. `place === 1` is the existing result-level win indicator. The existing Main Event / “Финал месяца” signal is `tournaments.is_final`; it is not inferred from title or description, and its stored `tournament_type` remains `classic`. `qualification_final` is a separate format. These are inventory facts only; defining eligibility, award rules, event grouping, and title/display policy requires product approval before implementation.

## Open visual/data checks before implementation

1. Confirm production-resolved artwork for the eight legacy types whose default files are absent from this repository.
2. Confirm the owner’s preferred label and visual treatment for the special `is_final` championship trophy and whether Qualification Final receives a normal format trophy.
3. Review portrait, square tile, list-row, and detail layouts at mobile widths. Existing square format art can seed medal silhouettes, but it should not be cropped into an assumed medal without design review.
4. Preserve current achievement visuals and earned states unchanged; do not make trophies a tier, XP, or player-level system.
