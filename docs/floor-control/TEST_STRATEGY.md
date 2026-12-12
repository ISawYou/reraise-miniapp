# Стратегия тестирования

## Future LIVE domain gates (not implemented by Shadow Phase 1)

- Registration eligibility, cancelled/waitlist/attended, elimination and re-entry остаются обязательными для будущей интеграции, но Shadow Phase 1 их не реализует и не симулирует.
- Public player DTO и print-agent contract тестировать только в будущих фазах; Phase 1 не публикует игрокам состояние и не создаёт print jobs.

## Shadow Phase 1 disposable PostgreSQL integration (обязательно до любого sandbox pilot)

- Применить весь актуальный migration chain к disposable PostgreSQL 16.
- Начальная конфигурация: 5 столов, 46 доступных мест; расширение до 50 и добавление дополнительных столов.
- Запрет отключения занятого 10-го места и закрытия занятого стола; одновременное занятие одного seat сериализуется, один участник не может быть и queued, и seated.
- FIFO по arrival sequence при постановке в очередь в другом порядке; постоянный номер ticket отделён от текущей позиции; seat-next требует отдельного действия.
- Move и swap атомарны; искусственная ошибка после изменения placement откатывает state, revision, event и receipt.
- Идемпотентный exact retry до stale-revision проверки возвращает исходный ответ; payload mismatch отклоняется; конкурентное создание сессии по одному ключу не дублирует её.
- Composite FK блокирует cross-session participant/table/seat references; session, events и receipts нельзя удалить каскадом.
- OFF default отклоняет операции; middleware отказывает anonymous/player/operator и пропускает Super Admin; server feature guard повторно требует `admin`.
- После полного набора команд сравнить counts в canonical registration/attendance/live-entry/rebuy/operations/PKO/results таблицах; Shadow test не пишет в них.
- Проверить сохранение session state после повторного чтения; isolation level `SERIALIZABLE`, row locks, constraints и retry на SQLSTATE 40001 подтверждаются реальным PostgreSQL.

Нужны real DB tests на disposable PostgreSQL с миграциями проекта; mock-only не подтверждает unique constraints, locks и rollback.

## Browser QA

Chromium Playwright CI покрывает Phase 1 UI на phone 390×844, tablet 1024×768 и desktop 1440×900: создать session, добавить synthetic participant, отметить arrival, FIFO queue и посадить queue head; сверить отсутствие горизонтального overflow и загрузить screenshots как CI artifacts. Local Chromium/Docker недоступны в текущей среде, поэтому локальный browser/PostgreSQL результат будет явно `NOT VERIFIED`; CI должен быть фактически SUCCESS до любого sandbox pilot. Hardware print QA относится к отдельной будущей фазе.

## Release telemetry and acceptance

Shadow pilot — без public view и live writes; сверять тестовую историю с наблюдаемым, но неизменённым каноническим roster. Live acceptance на одном отдельно утверждённом турнире, с запретом активировать в ходе игры без согласованного окна. Критерии/пороги ошибок и response owner согласуются до пилота.

## Обязательный до пилота gate

Все Phase 1 миграции и integration/concurrency/isolation/rollback tests запускаются на disposable PostgreSQL 16 ПОСЛЕ применения полного реального migration chain и ДО первого Shadow pilot. CI result должен быть реально SUCCESS; mock/unit pass недостаточно.

Phase 1 синтетический: tests для late-registration, no-show, re-entry and elimination rules не реализуют эти бизнес-правила и не используют canonical fixtures. Browser QA при отсутствии локального Chromium переносится в Playwright CI; до CI evidence local browser QA = NOT VERIFIED.
