# RERAISE Visual 2.0 — audit и зимний preview

Статус: draft для owner review. Ветка: `feature/visual-2-0`. База: `782b406f3621e8ae2392dbb467ca1c0602ff1af7` (локально совпадает с `origin/main` на момент начала работы).

## Границы

В этой ветке нет изменений Floor Control, production-конфигурации, базы данных, рейтинга, achievement thresholds, loyalty и stored avatar data. Preview доступен только локально по `/visual-audit`; он использует синтетического игрока «Лев Кузнецов», не вызывает API и не подключён к навигации приложения.

## Сводный UI-аудит

| Область | Что есть сейчас | Наблюдение |
| --- | --- | --- |
| Home | `app/page.tsx`, hero/header, carousel турниров, рейтинг, команды, клубная активность | Много контента и независимых loading flags; above-the-fold уже защищён от вторичного запроса, но визуальная иерархия ниже hero неоднородна. |
| Tournament list | `app/tournaments/page.tsx`, `TournamentVisual`, open/completed groups | Сильная artwork-карточка, но CTA/status/card surfaces используют разные радиусы и локальные цвета. |
| Tournament details/registration | `app/tournaments/[id]/page.tsx` | Функциональный flow хорошо покрыт состояниями; sticky/fixed CTA и таблицы результатов требуют отдельной проверки на 360px и safe-area. |
| Leaderboard | `app/leaderboard/page.tsx`, podium, season/statistics modes | Хорошая табличная структура; primary rank, current player и filters визуально конкурируют. |
| Profile | `app/players/[id]/page.tsx`, `components/profile/*` | Есть hero, KPI, follow, team, achievements, form и dealer card. Hierarchy можно усилить: identity → current season → medals/form → achievements. |
| Results | `app/players/[id]/results/page.tsx`, `ProfileResultRow` | Состояния loading/error/empty/pagination есть; medal semantics пока не вынесены в отдельный reusable presentation primitive. |
| Achievements | `app/players/[id]/achievements/page.tsx`, `AchievementVisual` | Artwork и medium derivatives уже поддержаны; UI-представление и backend catalog исторически дублировались, часть shadow-list остаётся риском. |
| Academy | `app/academy/*`, `components/academy/*` | Отдельная зелёная learning-сцена и progress states; стоит унифицировать surface/title rhythm с player screens, сохранив плотность trainer UI. |
| FAQ | `app/faq/page.tsx`, `components/faq/*` | Guide имеет собственную CSS-систему и artwork fallback; нуждается в проверке заголовков, раскрытия и длинных строк на 360px. |
| Bottom navigation | `components/bottom-nav.tsx` | 4 пункта, safe-area-aware fixed bar, active state; требуется единый token для высоты, контентного bottom padding и focus-visible. |

### Сквозные проблемы

- Onest подключён через `next/font`, но fallback в `globals.css` — Arial; это даёт потенциальный font swap и разный метрик на preview/Telegram.
- Цветовая система фактически есть, но не оформлена: `#d7b55a`, `#d5b867`, `#f0d38a`, зелёные surfaces и десятки opacity-градаций повторяются inline.
- Повторяются surface/card/button/radius patterns: `rounded-xl`, `rounded-2xl`, `rounded-[24px]`, `rounded-[28px]`; это затрудняет консистентное изменение.
- `AchievementVisual` хорошо решает asset fallback и derivatives, но компонент намеренно рендерит декоративные `img` с `alt=""`; текстовый label должен оставаться рядом и не зависеть от artwork.
- Loading states существуют на большинстве data screens, но не имеют общего skeleton contract; audit preview предлагает reserved-height shells, чтобы избежать layout shifts.
- Safe-area shell уже использует Telegram variables и `viewportFit=cover`; для реального device review нужно проверять именно full-page scroll с fixed nav/CTA, а не isolated component screenshot.

## Дизайн-система: инвентарь

### Assets и primitives

- Бренд/типографика: `app/layout.tsx` (`Onest`), `app/globals.css`.
- Tournament artwork: `config/tournament-visuals.ts`, `components/tournaments/tournament-visual.tsx`, `components/tournaments/tournament-card.tsx`, `public/tournament-assets/*`.
- Achievement artwork: `config/achievement-visuals.ts`, `components/achievements/achievement-visual.tsx`, `public/achievement-assets/*`, `thumb/` и `medium/` derivatives.
- Avatar: `lib/player-avatar.ts`, `components/profile/player-avatar-image.tsx`, team avatar primitives в `components/teams/team-ui.tsx`.
- Profile primitives: `components/profile/profile-primitives.tsx`, `profile-result-row.tsx`, `profile-upcoming-row.tsx`.
- Navigation/shell: `components/bottom-nav.tsx`, `components/telegram-app-shell.tsx`, `app/globals.css`.
- FAQ/Academy имеют специализированные primitives/styles, которые не следует механически объединять с admin UI.

### Предлагаемые tokens (без внедрения в бизнес-логику)

```text
surface.canvas       #070908
surface.elevated     #0d1410 / white 4–6%
surface.strong       #15231b
accent.gold          #d7b55a
accent.gold-soft     #f0d38a
accent.green         #568b70
status.success       #90c9a8
status.danger        #e0a4a6
radius.card          24px
radius.control       12px
radius.pill          999px
space.screen         16px mobile / 24px desktop
nav.bottom-reserve   safe-area + 108–128px
```

## Screenshot inventory и ограничения проверки

План локальной фиксации: full-page screenshots (не isolated components) для `/`, `/tournaments`, `/tournaments/[synthetic]`, `/leaderboard`, `/players/[synthetic]`, `/players/[synthetic]/results`, `/players/[synthetic]/achievements`, `/academy`, `/faq` и `/visual-audit` на 360×800, 390×844, 430×932 и desktop 1440×1000. Для каждого screen нужны normal, loading/empty/error where the route can reproduce them, а также Telegram safe-area emulation и reduced-motion.

В этой draft-ветке production routes не получили fixture injection, поэтому реальный full-page inventory этих data-dependent screens не следует выдавать за verified screenshots. Verified local preview — `/visual-audit`, где есть переключение трёх направлений и winter on/off; его screenshots лежат рядом в `docs/visual-audit/` при наличии локального capture environment.

## Три направления

1. **Premium dark sports club** — основной кандидат: зелёное сукно, тёплое золото, мягкая radial depth, крупный hero и клубная форма. Сохраняет текущую RERAISE identity.
2. **Modern competitive sports profile** — более спортивный профиль: крупнее rank/metrics, сильнее контраст, tighter cards, подходит для leaderboard/profile и соревновательного контекста.
3. **Minimal clean dark** — почти монохромная сцена, gold только для CTA/status/medals, больше воздуха и меньше декоративного шума; наиболее безопасна для FAQ/Academy reading flow.

Локальный owner preview: `/visual-audit`. Направления меняются без перезагрузки, fixture остаётся синтетическим.

## Winter Edition concept

- Небольшой CSS Santa hat поверх avatar presentation layer; исходный avatar URL/данные не меняются.
- Один festive home banner, золотисто-зелёный glow, 2–3 декоративных символа; без snow particles, auto-motion или плотных паттернов.
- `aria-hidden` у декоративных слоёв, смысловой текст остаётся обычным DOM-текстом.
- `prefers-reduced-motion: reduce` отключает transitions/animations.
- Акцент включается отдельным state toggle в preview и может быть удалён одним seasonal module после owner review; permanent visual tokens от него не зависят.
- Для production-проработки нужен runtime flag на уровне UI composition, но в этой ветке production config намеренно не добавляется.

## Player identity / achievements / medals

Существующий engine берёт агрегаты из `results`, синхронизирует `player_achievements` через repository и сохраняет earned achievements. Пороговые правила менять нельзя. Artwork уже имеет tier frames bronze/silver/gold/diamond и derivatives.

Предложение presentation-only: строить historical medals из завершённых результатов (`place = 1/2/3`) и показывать их в profile/results summary как gold/silver/bronze counts. Это read-model/UI aggregation поверх существующих completed results, без новых правил XP, thresholds, rewards или migration. Не смешивать medal count с achievement progress.

Профиль: identity и season rank — в первом экране; затем 3 KPI (rank/points/form), historical medal strip и last results; achievements — отдельная визуальная surface с текущим tier, progress и next milestone. Skill level можно показывать только как descriptive label рядом с существующим rating/season context после owner/product decision; не вычислять новый уровень в рамках этого workstream.

## Shared component plan

Phase 1: tokens + `Surface/Card/Button/StatusPill/Avatar/Medal/SectionHeader` presentation primitives, migrate only player-facing surfaces. Preserve props and data fetching.

Phase 2: unify `TournamentVisual`, `AchievementVisual`, profile result row and loading shells; add focus-visible, min touch target 44px, text wrapping and image reserved boxes.

Phase 3: opt-in winter composition wrapper for avatar/banner/decorations, with reduced-motion and removal path.

Do not include admin/Floor Control components in this ownership boundary.

## Suggested phased implementation

1. Owner chooses direction from `/visual-audit`.
2. Establish tokens and shared primitives; no business logic changes.
3. Apply profile/results/leaderboard hierarchy and medal read-model presentation.
4. Apply home/tournament/academy/FAQ surfaces with full-page screenshot review at 360/390/430/desktop.
5. Add winter layer behind an independently switchable UI flag; accessibility and reduced-motion review.
6. Final regression: existing tests, mobile keyboard/focus, Telegram safe areas, loading/error/empty states, and diff review against Floor Control files.

## Ownership / overlap risks

This branch owns player-facing `app/`, `components/profile`, `components/achievements`, `components/tournaments`, `components/bottom-nav`, `components/academy`, `components/faq`, `app/globals.css` and preview/docs only. It must not touch `app/admin/tournaments/[id]/control/**`, admin console CSS, operation cells, live-control routes or related Floor Control tests. Shared `globals.css` and root layout are possible merge-conflict hotspots; keep future token changes additive and review them separately.

## Tests and local preview

```bash
npm ci
npm run lint
npm run test
npm run dev
```

Open `http://localhost:3000/visual-audit`. Use the A–D screen tabs, direction tabs and `Зимняя редакция` toggle. The URL also accepts `?screen=home|profile|trophies|achievements&winter=0|1`. Capture full viewport at 360/390/430px and desktop; repeat with winter off and OS reduced-motion enabled. The preview itself has no database dependency; in an env-less checkout the shared root `AccessGate` may log an expected `/api/auth/me` 500 while the preview still renders. The route calls `notFound()` in production builds, so `noindex` is not its only protection. No production write/deploy/merge is part of this workstream.

## Phase B — accepted concept refinement

### Four reference screens

The preview now separates four product concepts rather than repeating one dashboard layout:

- **A Home** — one format-specific upcoming tournament hero, registration CTA, current form, last result and trophy shortcut.
- **B Player profile** — identity first, season rank/form second, then format trophies and recent form.
- **C Trophy collection** — six supported-format fixtures with their own existing tournament artwork, victory counts, selectable-card affordance, and distinct Main Event/Championship labels.
- **D Achievements** — featured earned achievement, tier progression, locked secret achievement and details affordance. Existing artwork is shown as a reference only; production artwork/config is untouched.

The three directions now differ in scene treatment and information emphasis: club uses green-cloth depth and warm metal, competitive uses tighter status/rank emphasis, and minimal uses a quieter surface hierarchy. They share the same RERAISE identity and fixture data so owner review can compare structure rather than unrelated content.

### Correct trophy product concept

Trophies are not a gold/silver/bronze wallet or generic medal counter. A trophy belongs to a tournament format and uses that format’s visual identity. The profile entry point opens a collection where each format has a victory count; a future detail sheet can list the individual completed victories with event name and date. `Main Event` and `Championship` are special event labels, not new reward rules. Phase B is visual-only: no table, schema, repository, result aggregation or reward logic was added.

### Winter before/after

Winter remains an independent composition layer. ON adds the CSS hat overlay, seasonal banner and restrained warm accent; OFF removes them while keeping the permanent screen hierarchy unchanged. The hat has a red curved cone, white trim and separate white pompom; it is positioned over the presentation avatar, with no change to stored avatar data. Decorative layers are `aria-hidden`, no particles/blocking overlay are used, and reduced-motion disables transitions.

### Screenshot inventory

`docs/visual-audit/phase-b/` contains 18 local captures:

- `home|profile|trophies|achievements-{360|390|430}-winter-on.png`
- `home|profile|trophies|achievements-desktop-winter-on.png`
- `home-390-winter-off.png` and `achievements-390-winter-off.png`

Captures were made against synthetic fixtures on the disposable local server. The mobile preview uses a bounded shell and left-aligned review canvas to guarantee no horizontal clipping in the actual PNG viewport; this is a preview capture constraint, not a production layout change.

### Baseline comparison

The unchanged baseline was checked in a separate disposable clone at `782b406f3621e8ae2392dbb467ca1c0602ff1af7`, with a fresh `npm ci` from the same lockfile and the same Vitest config:

| Run | Test files | Tests |
| --- | ---: | ---: |
| Baseline `782b406` | 11 failed · 314 passed · 27 skipped | 69 failed · 3987 passed · 470 skipped |
| Phase B worktree | 11 failed · 315 passed · 27 skipped | 69 failed · 3994 passed · 470 skipped |

The 7-test increase is the new focused preview suite, all passing. The 69 failing individual tests and 11 failing files are unchanged between runs: admin-delete-player env import, PKO Playwright dependency, player-blocking assertion, Bomb Pot/Free-roll config assertions, hidden achievement display, player-merge mocks, qualification amber, follow UI, and live registration marker. No Phase B file appears in the failing set.

### Remaining implementation risks

- Real trophy collection needs a read model over completed results and a product-approved supported-format catalog; it must not infer victories from achievement tiers.
- Individual trophy details need a stable event/date contract and a decision for merged-player history, without introducing reward semantics.
- Production seasonal enablement still needs an independently removable UI flag; Phase B deliberately does not add production configuration.
- Actual player-facing routes still need full-page fixture capture in a data-backed disposable environment; the four preview screens are not a claim that production routes were visually verified.
- Shared root CSS/layout and `app/visual-audit/page.tsx` remain merge hot spots; Floor Control files remain out of scope.
