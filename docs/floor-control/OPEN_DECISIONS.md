# Открытые решения владельца

Вопросы, которые нельзя достоверно вывести из кода и нельзя решать выдуманной бизнес-политикой:

1. **Турнирный допуск:** какие конкретно условия (оплата/бесплатный вход, registration, физическая оплата если применимо, tournament status) позволяют Front Desk выдать seat? Кто и как допускает игрока из registration waitlist? Floor не должен обходить текущие правила.
2. **Re-entry:** физическая очередь относится к player или каждому новому tournament entry? Старый выбывший entry освобождает место; порядок создания нового entry и новое место должны быть определены правилами турнира.
3. **Initial seating:** RNG/seed, равномерное распределение, порядок по регистрации, фиксация результата и возможность ручной правки. Кто разрешает менять место после старта?
4. **Late registration:** рассадка позднего участника, приоритет свободных мест и приоритет очереди; что происходит при наличии registration waitlist и physical seating queue одновременно?
5. **Блайнд-позиции:** допустимо ли выбирать seat с учётом button/blinds; запретные места/пересадки и компенсация относительно блайндов. До решения не автоматизировать такую логику.
6. **Capacity (решено для Phase 1 fixture):** 5 столов по умолчанию; один на 10 мест, остальные по 9 с возможностью расширить; 46 standard / 50 мест для исходных пяти столов. Номер permanent 10-seat стола выбирается при создании сессии. Новые столы можно добавлять без программного лимита; этот fixture не устанавливает live вместимость клуба.
7. **Queue semantics:** FIFO без исключений или есть priority/seat reservation; срок offer; что значит «следующий» при отсутствии игрока; отмена и повторная постановка.
8. **Staff capabilities:** кто выдаёт Front Desk/Pit Boss/Dealer grants, срок и отзыв, нужны ли два подтверждения для swap/dissolve, кто может менять очередь вручную.
9. **Player visibility:** публично показывать весь зал и все nicknames или только свою посадку/стол; разрешённая информация о выбывших; задержка при пересадке и offline threshold.
10. **Режим rollout:** владелец назначает пилотный турнир и смену, ответственного на месте, допустимый downtime и правило сверки при выключении LIVE. LIVE не входит в первый выпуск.
11. **Принтер:** ОС стойки, модель/firmware revision и actual TSPL/ESC/POS mode, cutter, ширина roll/label, driver, допустимость установки локального агента и способ его обновления/отзыва.
12. **Билет:** ticket numbering scope, срок действительности, что именно обозначает «вход», формат даты/МСК, reprint policy и фраза на очередном билете. Ник — только публичный nickname.
13. **Dealer workflow:** какие действия дилер вправе подтверждать, требуется ли Pit Boss approval; связь со сменой и конфликт при незавершённой смене.
14. **PKO:** кто фиксирует события, допускается ли dealer-origin event с подтверждением Pit Boss, способ split, физическая фишка/трей, повод и порядок correction, безопасный single-writer процесс.
15. **Operations and targets:** минимальная частота refresh/требования realtime, целевые времена посадки, SLA print agent, аудит-retention и response owner.

## Безопасные проектные предположения для Phase 1

- Не менять регистрацию, rating, results, attendance, Poker Clock, dealer payroll и PKO accounting.
- Все staff операции с seating — tournament-scoped, revision-checked, idempotent, audited; deny-by-default.
- Shadow data никогда не попадает в player DTO и не пишет в live таблицы.
- Система рекомендует перемещения, но не перемещает молча.
- Печать асинхронна; физический результат может быть `uncertain`, повтор требует действия человека.
- Ни один из этих пунктов не разрешает LIVE или изменение правил admission.

## Решено владельцем для Shadow fixture

- 5 столов по умолчанию: один постоянный 10-seat (его номер настраивается), остальные четыре обычно 9-seat и могут расшириться до 10.
- Standard capacity 46; текущий максимум 50. Добавление столов разрешено, hardcoded max table count запрещён.
- FIFO physical queue по arrival sequence с постоянным ticket number участника и отдельной текущей позицией; next player виден; место освободилось — предложить, не сажать автоматически.
- Ручные move/swap; несколько открытых seat slots за столом; только подтверждённые операции. Table break/recommendation — позже.
- Player view в будущем показывает весь зал с public nicknames; SHADOW скрыт.
- Shadow Phase 1 доступен только Super Admin; другие роли остаются в текущей админке.
- Online-only, stale indicator, неподтверждённые изменения не ставятся в offline queue.
- Windows website browser + USB XP-365B, adhesive labels; macOS development test; local print-agent preferred. Firmware/mode/cutter/receipt roll физически не проверены.

## Phase 1 project assumptions (not live policy)

Synthetic participants only. Five-table configuration is seeded in every new test session; no real roster import/sync. No placement suggestions, automatic balancing, printer, Dealer UI, player API, Poker Clock, Telegram, registration/re-entry, or PKO integration. SHADOW only; OFF is default and LIVE has no representation.
