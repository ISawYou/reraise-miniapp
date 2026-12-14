# Tournament trophy collection · visual inventory

Status: this inventory informed the separately reviewed trophy collection. Current display policy and implementation are summarized in the Player Experience V2 audit. No tournament award rules, player levels, achievement changes, or schema changes are introduced by this candidate.

## Tournament identities and artwork

The domain has 14 `TournamentType` values in `types/domain.ts`; `config/tournament-visuals.ts` is the canonical type-to-artwork map. Six formats currently have committed local artwork and matching 512px card derivatives:

| Format | Original | Card derivative |
| --- | --- | --- |
| Crazy Pineapple | `public/tournament-assets/pineapple.png` | `pineapple-card.png` |
| Bomb Pot | `bomb-pot.png` | `bomb-pot-card.png` |
| Main Event (`boost_rating`) | `boost-rating.png` | `boost-rating-card.png` |
| Free-roll | `free-roll.png` | `free-roll-card.png` |
| Omaha / Hold’em Mix | `omaha-holdem-mix.png` | `omaha-holdem-mix-card.png` |
| Progressive Knockout | `progressive-knockout.png` | `progressive-knockout-card.png` |

The other eight domain types are Classic, Qualification Final, Phoenix, Deep Stack, Bounty, Boss Bounty, Win The Button, and Mystery Bounty. The default map names legacy PNG paths for them, but those files are not present in the checked-in `public/tournament-assets/` directory. They may be supplied by stored/admin-managed visual configuration at runtime; confirm the effective production URLs before a collection art pass. Classic and Qualification Final intentionally share the neutral Classic default path. Tournament visuals support configurable scale/offset/opacity and optional Home/list/profile geometry; collection artwork should reuse the resolved format identity and avoid making filename guesses.

The approved trophy collection displays 13 formats: `qualification_final` remains a valid domain/tournament type but is not presented as a collectible trophy. `boost_rating` keeps its persisted identifier and artwork; its player-facing collection label is “Main Event”. The collection uses the existing approved volumetric medal assets rather than cropping tournament card art. This policy does not alter tournament creation or result semantics.

The existing tournament visual component renders format artwork in a masked, non-interactive layer. Profile upcoming and result rows use compact tournament visuals, while Home and list cards have larger variants. These are useful sources for consistent format marks, but they are rectangular/card artwork rather than trophy medals. No dedicated per-format trophy medal assets currently exist.

## Achievement artwork and semantics

`config/achievements.ts` contains 36 achievement definitions organized into eight progression families (In Game, Triumphator, Player Path, ITM, Community, Terminator, Boss Hunter, and Streak), plus four individual Legendary achievements. `config/achievement-visuals.ts` maps 12 achievement visual keys and four tier-frame keys. Full-size, medium, and thumbnail PNGs are committed under `public/achievement-assets/`.

The tier frames are Bronze, Silver, Gold, and Diamond (the internal legacy key remains `platinum`). These frame assets visually denote achievement progression. Keep that language distinct from tournament-format victory medals: a tournament trophy should identify the format and the specific event win, not reuse an achievement tier or imply an XP/level system.

## Existing profile surfaces

- The profile hero contains avatar/edit controls, nickname, up to three featured achievements, and the player’s rank, points, tournament count, and knockouts.
- A separate Achievements card links to the full achievement page and summarizes earned family/legendary groups.
- “Последняя форма” shows recent completed tournament results with format artwork and links to the full results history at `/players/[id]/results`.
- The player’s tournament count and recent results already give a natural transition from identity to history; a collection should complement these surfaces rather than compete with the hero’s statistics.

## Implemented placement and history behavior

The separate “Трофеи турниров” collection entry is placed near Achievements below the profile hero. It lists each displayed format and victory count, then opens a format-specific event history with event title and date. The per-format detail includes grouped holder counts and deterministic leader ranks. Achievement artwork and earned states remain separate. No special championship trophy is awarded; `is_final` does not imply a championship category.

The domain persists `tournament_type` on each tournament and `place` on each result, so historical result rows can be visually inspected against their related tournament. `place === 1` is the existing result-level win indicator. The existing Main Event / “Финал месяца” signal is `tournaments.is_final`; it is not inferred from title or description, and its stored `tournament_type` remains `classic`. `qualification_final` is a separate format. These are inventory facts only; defining eligibility, award rules, event grouping, and title/display policy requires product approval before implementation.

## Open visual/data checks before implementation

1. Confirm production-resolved tournament-card artwork for the eight legacy types whose default files are absent from this repository; trophy medal artwork is independently provided.
2. Championship trophy awarding remains pending explicit owner rules; Qualification Final remains excluded from the displayed collection.
3. Preserve current achievement visuals and earned states unchanged; do not make trophies a tier, XP, or player-level system.
