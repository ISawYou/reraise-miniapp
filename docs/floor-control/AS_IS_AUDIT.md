# AS-IS аудит

Аудит выполнен по checkout с тем же Git tree, что и `main` `7acebf016c33d7f54bf0828f04e03f61118b21c5`. Graphify CLI недоступен (`python3 -m graphify`: `No module named graphify`). В репозитории есть `graphify-out/graph.json`, но снимок датирован 11 ноября и устарел относительно проверяемого main; он не использовался как доказательство актуальных связей. Ниже — прямые подтверждённые ссылки на исходники текущего tree.

## Уже есть

| Область | Источник и фактическая роль |
|---|---|
| Регистрация | `features/tournaments.ts::registerPlayerForTournament`, `admitPlayerToTournament` и `features/tournament-waitlist-capacity.ts`: транзакционные проверки вместимости/late registration, promotion waitlist, no-show policy. `registrations.status` — registered/waitlist/cancelled/attended. |
| Приход | `tournament_attendance` в `lib/db/schema/tournamentLiveState.ts`, `setTournamentPlayerAttendance`; `arrived_at` сохраняет первый приход даже при снятии/повторной установке отметки. Это отдельный факт от registration status. |
| Входы и live operations | `tournament_live_entries`, `tournament_rebuy_state`, `tournament_operations`; `features/tournaments.ts::setTournamentPlayerRebuyState`, `setTournamentPlayerElimination`; completion фиксирует результаты через `features/postgres-tournament-completion.ts`. Эти сущности — не рассадка. |
| Выбытие и место | `tournament_player_eliminations`; `getDerivedEliminationPlaces` использует поле прибывших и время выбывания (`lib/tournament-placement.ts`). Возврат в игру ограничен вместимостью. |
| Staff console | `app/admin/tournaments/[id]/control/page.tsx`, `table.tsx`, `mobile-player-list.tsx`, `operation-cells.tsx`, `console.module.css`; серверные API под `app/api/admin/tournaments/[id]/`. UI уже имеет поиск, компактную таблицу, очереди сохранения и polling, но не карту столов/мест. |
| Права | `middleware.ts`, `lib/admin-permissions.ts`, `lib/admin-auth.ts`. Operator — fail-closed точный method/path allowlist; отдельные server actions сами проверяют роли. Глобальный wildcard опасен и не нужен. |
| PKO | `tournament_pko_events`; `lib/repositories/pko/PostgresPkoLedgerRepository.ts` сериализует запись блокировкой строки турнира, revision и eventId; `lib/progressive-knockout-core.ts` — replay/учёт и void-события. Повторный ledger не нужен. |
| Дилеры | `dealer_profiles`, `dealer_shifts` (`lib/db/schema/dealers.ts`) — отдельная кадровая/payroll модель, не столы и не tournament role. Наличие связи смены с турниром не является назначением к столу. |
| Poker Clock | `lib/poker-clock-client.ts`, `app/api/tournaments/live-state/route.ts`, `lib/hooks/use-tournament-live-state.ts`, `types/poker-clock-live-state.ts`; это внешний интеграционный read model/polling и отдельный finish endpoint. Он не предоставляет сущность столов или посадки. |
| Player view | `app/tournaments/[id]/page.tsx`, `app/api/tournaments/[id]/active-players/route.ts`, `features/tournaments.ts::getActiveTournamentPlayersForPublicView`; DTO уже санитизирован для публичных ников/аватаров и live-статуса, но не содержит стола/места. |

## Подтверждённые отсутствия / границы

В Drizzle schema и текущих маршрутах не обнаружена каноническая таблица столов, мест, активных назначений мест, физической очереди или принтерных заданий. `tournament_live_entries` — запись входа/участника, а не seat assignment. `registrations.waitlist` — очередь допуска/регистрации и не должна переиспользоваться для физической очереди.

Ряд `/api/admin/tournaments/[id]/*sheet*` или legacy-именованных маршрутов ещё присутствует в дереве. До Phase 1 следует удостовериться по handler, что они retired/без внешней записи; новый модуль не должен вызывать их. В текущем scope это не блокирует архитектурный проект, но является явной проверкой интеграционных границ.

## Главные интеграционные риски

1. Разделить отметку прихода, допуск, вход/re-entry, живое место и физическое место; существующие функции имеют важные атомарные инварианты.
2. Внести назначение места в ту же согласованную транзакционную границу, что и лимиты/registration, иначе два параллельных сотрудника могут продать/назначить последнее место.
3. Не приписывать собственную семантику `registrations.status='attended'`: она может выставляться при завершении, в то время как реальный check-in живёт в `tournament_attendance`.
4. Не менять существующую capacity policy: доступность регистрации/игры не равна свободному физическому стулу.
5. Dealer payroll и Poker Clock остаются соседними системами; ни одна не должна стать неявным источником рассадки.

## Review #6262258788 и Phase 1 scope

Операционные замечания review приняты: Phase 1 session-scoped aggregate не имеет `tournament_id UNIQUE`, canonical registration/player/entry IDs или FK к live таблицам; participant полностью synthetic. Сессии не удаляются, retention policy до решения владельца не вводится. Одно текущее состояние участника допускает ровно `queued XOR seated`; составные FK включают `session_id`. В review рекомендованы 7 demo tables, но последующее явное owner decision устанавливает 5 как Phase 1 default; 46 standard / 50 current max. Shadow initially Super Admin-only; operator/dealer grants отложены.
