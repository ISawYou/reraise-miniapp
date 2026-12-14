# RERAISE Player Experience V2 — audit and local concepts

Status: trophy improvements and format statistics are a review candidate. The two profile directions are interactive local prototypes only; no home or profile redesign is wired into the player-facing application.

## Baseline and evidence

- Candidate branch: `feature/player-experience-v2`, based on `origin/main` at `3136078c3b96e660b43b452c26c7fac7f605b5e5` (the released trophy collection plus AKIS changes).
- AS-IS images were captured from that baseline's production build, authenticated with a synthetic signed cookie, and backed by the local disposable PostgreSQL database at migration chain 52/52. Fixture identities and tournaments are synthetic.
- Browser measurements covered 360, 390, 430, and 1440 CSS pixels on Home, tournament list, own and visitor profile, achievements, trophy collection, format history, and results. The baseline document width matched the viewport in each captured route.
- Existing graphify output was not present in the checkout. The audit used repository documentation, route components, feature models, repository interfaces, SQL and browser captures.
- Baseline screenshots and concepts: [screenshots and local preview guide](player-experience-v2-preview/README.md).

## AS-IS findings

| Surface | Observed behavior and visual issues |
| --- | --- |
| Home | The page leads with the player's identity and current tournament context. With no open events, the season rating, team rating and club activity areas create a long stack of empty or explanatory states. Personal awards are not surfaced as a compact player showcase. |
| Own profile | The hero combines avatar, nickname, follow counts, rank, rating, tournament count and knockouts. Trophy and achievement cards follow as separate destinations, then team, upcoming events and recent results. The fixed bottom navigation can sit over content while scrolling. Logout appears on the own web profile and is subject to the existing Telegram visibility rule. |
| Visitor profile | Reuses the profile hierarchy without own-account actions. This makes identity and collection placement consistent for a visitor, while profile editing and logout remain owner-only. |
| Achievements | Family progress and legendary awards are visually distinct from tournament results. Repeated tier/helper copy and narrow progress labels add density at mobile sizes. Achievement definitions, earned states and featured selection are preserved. |
| Trophy collection | Fourteen format tiles were shown, including Qualification Final. Earned tiles followed catalog order instead of leading the collection. Locked-state “Закрыт” pills crossed medal art, and the per-format detail showed victories without club standing or leaders. |
| Profile trophy preview | The 40×40 `rounded-full` image containers clipped the approved medals' non-circular silhouettes. The trophy entry sat next to the achievements entry but had no compact personal selection. |
| Tournament artwork and type names | Existing medal art is present for every currently displayed trophy format. Some older tournament card artwork URLs are not in the repository and can fall back to compact type marks. `boost_rating` is an internal format identifier; the player-facing copy is being changed to “Main Event” while admin form options and stored data retain their existing contract. |
| Responsive/accessibility | No horizontal document overflow was measured at the four audited widths. The bottom navigation is fixed, so long-page captures show it over content during scroll. Existing card/image alt text is inconsistent; the medal component now announces locked state through its image description and uses a decorative lock glyph. |

AS-IS screenshots are captured from actual application routes in a production build. These images document the pre-candidate layout; the concept pages below are separate synthetic prototypes.

## Trophy collection candidate

1. The display catalogue contains 13 formats. `qualification_final` remains in `TournamentType`, tournament creation, history and AKIS. This change only excludes it from trophy presentation and the displayed trophy counter.
2. The public label for the existing `boost_rating` format is “Main Event”. Its type value, `boost-rating` collection URL, artwork path, rating calculations and historical results are unchanged.
3. Earned medals lead the collection, ordered by wins descending. Ties use the stable format catalogue order; locked formats follow in that same order.
4. The shared `TrophyMedal` component handles compact profile preview, collection grid and detail sizes. Earned art keeps its original color/material, with a restrained warm shadow. Locked art is grayscale and subdued with a small lock mark. The medal image itself is not clipped by a circular wrapper.
5. A selected format detail adds personal win count, club competition rank, count of canonical players with that medal, up to five leaders with profile links, and the selected player's existing victory history.

### Statistics semantics

- Counts derive only from canonical completed results with `place = 1`, joined to the persisted tournament format. Results are not recalculated and no statistic is stored.
- The format aggregate runs only after a visitor opens that format's detail. It returns one grouped count per canonical player, not event histories; the home/profile summary remains the existing per-player grouped query.
- Merged-away player rows are excluded by `players.merged_into_player_id IS NULL`. Existing account-merge reconciliation moves historical result ownership to the canonical player; the URL target is also resolved to that canonical player.
- Equal win totals share competition rank (1, 1, 3). The displayed leader list is deterministic by wins descending, case-insensitive nickname, then canonical player ID.
- A player with no wins has rank `null`; a format with no wins has zero holders and an empty leader list. Corrected outcomes are naturally reflected because aggregation reads the currently persisted completed result row.
- Historical result corrections, Qualification Final mechanics and AKIS data are untouched. `is_final` is not used to invent a championship trophy.
- No schema change or migration was added. The active PostgreSQL repository uses indexed join columns and database-side grouping. The inactive legacy Supabase repository explicitly reports that this aggregate is unsupported rather than loading every event into memory.

## Profile and Home design directions

Both prototypes use RERAISE's dark emerald, black and warm gold palette and the existing volumetric trophy and achievement assets. Neither prototype replaces the actual routes.

### A — Premium Player Card (recommended)

Compact player identity card, a clear four-stat row, and a restrained personalized award strip. On Home, a short player-season welcome card precedes the tournament card and results. This direction preserves the current app's scan path and is the safer fit for Telegram mobile.

### B — Player Showcase

A larger avatar/identity stage, stronger lighting, and a more prominent collection shelf. The card gives the player's personality and awards more room, with sports statistics in a separate row. It is more expressive but takes more vertical space on a Mini App screen.

The preview switcher includes Home, own profile, visitor profile, collection, a medal detail, and a showcase editor. The player-state selector shows an empty account, a newcomer with one medal, and a veteran with a larger collection. The editor enforces three selections per category in prototype state only.

## Personal showcase proposal

- Preserve the existing featured-achievement selection and show up to three earned achievements plus up to three earned format trophies.
- If no trophy is selected, automatically feature up to three earned formats by win count descending, then stable catalogue order. Never fill the shelf with locked awards.
- Keep Home's compact preview limited to those selected/fallback rewards. Remove the old achievement-count helper from a future welcome card only when the richer composition is approved.
- Persisting featured trophies needs storage and a migration; it is deliberately not implemented. The local prototype selection resets with the page.

## Future progression architecture (proposal only)

Keep identity, rating, achievements, tournament trophies and any eventual progression as separate presentation modules. A future level/XP progress strip could occupy the profile's secondary identity row and Home's compact player card without owning results or award logic. Define no XP rules, paid-entry incentives, points economy or loyalty rewards in this phase. Championship trophy awarding remains pending explicit owner approval.

## Logout compatibility

Existing behavior remains the contract: own web profile can show logout, Telegram Mini App hides it, and visitor profile hides it. The prototypes place a future exit action under an “Аккаунт” settings area, without changing authentication code. Auth maintenance work is outside this branch.

## Suggested phases

1. Review and accept the isolated trophy label/order/medal/statistics candidate.
2. Owner chooses Premium Player Card or Player Showcase and reviews real route screenshots at Telegram sizes.
3. Implement approved profile/Home layout in a separate change, preserving current navigation, registration, achievements and logout behavior.
4. Separately specify and review storage for featured trophies before any migration.
5. Only after owner-defined rules, consider future progression and championship presentation as separate product work.

## Scope boundary

No migrations, XP, levels, loyalty, reward economy, championship award rules, rating changes, achievement-definition changes, tournament-operation writes, AKIS changes, Floor Control changes, merge or deployment are included.
