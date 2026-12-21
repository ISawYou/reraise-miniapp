# RERAISE Wrapped 2026

## Data definition

- The period is the Moscow calendar year as `[2025-12-31T21:00:00Z, 2026-12-31T21:00:00Z)`. It is evaluated from `tournaments.start_at`, not the current rating season.
- Only `tournaments.status = 'completed'` results are read. The current model has no cancelled terminal status. Draft, open and closed tournaments are excluded.
- A player took part when the frozen result has `arrived = true`. For historical results written before this field existed, the established compatibility rule is `arrived IS NULL AND rating_points > 0` (the same rule used by result repository queries). Rows with `arrived = false`, or with no positive legacy participation evidence, are excluded.
- A corrected result is read from the canonical `results` row on every open. The API response is private and `no-store`; navigating stories does not issue additional requests.
- Player identities that are blocked or merged away are not included in comparison cohorts. The current canonical account is the only identity that can read its own story.

The tournament model has no persisted `is_test`/`is_synthetic` marker. Its source values (`POSTGRESQL` and `LEGACY_GOOGLE_SHEETS`) identify storage history, not whether a tournament is real. Wrapped therefore does not guess from a title or a source value: it uses completed canonical result rows, and test fixtures belong in disposable databases. If production needs to host synthetic tournament rows, an explicit model marker is required before those rows can be safely filtered.

## Definitions and limits

- Tournament count is the count of eligible player result rows. The `(tournament_id, player_id)` unique key makes it a count of unique tournaments.
- A win is final `place = 1`; top three is `place <= 3`. Best results are the player's up-to-three best places, then earliest date for a tie.
- Favorite format is the most played tournament type; format ties are resolved by Russian display name. Strongest format requires at least three plays and maximizes wins per play; ties use wins, then display name. The second story is omitted when it would repeat the favorite-format story.
- Active month is the month with the most eligible starts in Moscow time; ties use the earliest month.
- Yearly rating points are summed from frozen `results.rating_points`. They describe the player's own accumulated total only. They are never used in player comparisons because the rating engine and scoring rules changed over time.
- Format wins are shown as statistics, separate from the lifetime format trophy collection returned by the existing trophy feature. Wrapped does not relabel annual wins as trophies. Its award story only lists actual achievement rows with `player_achievements.completed_at` in 2026 and names from `ACHIEVEMENTS_CATALOG`; there is no separate year-scoped format-trophy ledger.
- Final table participation cannot be calculated: the model stores finishing place but no per-tournament final-table size or final-table flag. Knockouts are hidden because the result field is non-null with a default of zero, so historic placeholder zeros cannot be distinguished from verified zero knockouts. PKO rating points are not treated as knockout counts.

## Comparison policy

Each comparison cohort contains other canonical, unblocked players with at least five eligible tournaments in 2026. The subject also needs at least five tournaments and the comparison group needs at least ten players. For the selected metric, the relative standing is `(strictly lower values + half of equal values) / comparison group size`; ties are midpoint ranked and the subject is excluded from that group. Only positive standings at or above 65% are shown with the group size in the copy. Comparisons cover wins, tournament count, top-three finishes, win rate and distinct formats won. No comparison uses seasonal rank or rating points.

## Story catalogue

The available story types cover intro, first tournament, tournament count, wins, best finishes, top three, yearly rating points, favorite format, strongest format, format range and per-format wins, active month, comparison, stored achievements and final card. A profile receives only applicable stories. Strongest format requires at least three plays and at least one win; one- and two-tournament profiles do not get a special zero-win story. A profile without an eligible result gets a two-card welcome with no invented stats.

## Release gate

- Wrapped-specific PostgreSQL integration runs against a disposable migrated database and tests the real `getAnnualStatistics` query.
- AKIS invitation tests pin their synthetic system date to keep response deadlines valid; production invitation logic is unchanged.

## Access and preview

- Public access requires `WRAPPED_2026_ENABLED=true` and 22 December 2026, 00:00 or later in `Europe/Moscow`.
- Production `docker-compose.yml` passes `WRAPPED_2026_ENABLED` to the server container and defaults it to `false`. `/api/settings` reports the same date-and-flag gate to the profile, so the owner's link is hidden while Wrapped is unavailable. The value is read at runtime; it is not a build argument or browser variable.
- Maintenance activation/deactivation: edit `/opt/reraise/.env` to set `WRAPPED_2026_ENABLED=true` or `false`, then recreate only the app container using its current image reference (no build or pull):

  ```sh
  cd /opt/reraise
  current_image="$(docker inspect re-raise --format '{{.Config.Image}}')"
  RERAISE_IMAGE="$current_image" docker compose --project-directory /opt/reraise -f /opt/reraise/docker-compose.yml up -d --no-deps --force-recreate app
  docker inspect re-raise --format 'image={{.Image}} status={{.State.Status}} health={{.State.Health.Status}}'
  curl --fail --silent --show-error https://re-raise.ru/api/health
  ```

  Keep the existing immutable image reference from the running container. The date gate remains in force when the flag is true. Unset means off because Compose supplies `false`.
- The owner preview is only rendered in development with `WRAPPED_2026_OWNER_PREVIEW=true`. It uses three hard-coded synthetic profiles and never calls the statistics API.
- Open via `/wrapped/2026`. Advent links may point to this route. Wrapped does not import Advent internals and no competing Home campaign banner is added.
- The Telegram Mini App login sets the signed `reraise_session` cookie at path `/`; the Wrapped same-origin API request includes browser credentials and resolves that cookie through the shared server auth function. A same-origin Advent link to `/wrapped/2026` uses the existing session and does not create a second one.
- Telegram's BackButton is wired when available; the stories use horizontal touch gestures and safe-area CSS. In regular mobile browsers the system back action closes the story. `prefers-reduced-motion` disables story animation.
- Saving builds a PNG locally and uses `navigator.share()` with a file where supported. Other browsers receive a direct PNG download.

## Local visual review

Run `npm run preview:wrapped-2026`, then open `http://localhost:3100/wrapped/2026?preview=owner`. The profile selector switches among returning, one-tournament and no-history synthetic players. Mobile review screenshots are under `docs/wrapped-preview/`.

| Возвращавшийся игрок | Один турнир | Без истории |
| --- | --- | --- |
| ![Начало истории игрока с большой выборкой](wrapped-preview/ace-mobile.png) | ![Сокращённая история с одним турниром](wrapped-preview/single-mobile.png) | ![Приветственная история без турниров](wrapped-preview/empty-mobile.png) |

Обновлённые слайды на той же ширине 390 px:

| Победы по форматам | Сравнение | Реальные достижения |
| --- | --- | --- |
| ![Годовые победы по форматам](wrapped-preview/format-wins-mobile.png) | ![Перцентиль среди игроков с пятью и более турнирами](wrapped-preview/comparison-mobile.png) | ![Сохранённые в профиле достижения](wrapped-preview/awards-mobile.png) |

Финальная карточка с сохранением PNG: ![Финальная Wrapped карточка](wrapped-preview/final-card-mobile.png)
