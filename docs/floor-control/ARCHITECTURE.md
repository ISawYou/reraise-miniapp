# Архитектура

## Слои и владение данными

Следовать текущему контракту `API -> Feature -> Repository -> PostgreSQL`: route аутентифицирует/валидирует transport; feature применяет турнирные правила; repository владеет транзакциями и маппингом. Клиент не принимает решение о доступности места, режиме SHADOW/LIVE или capability.

Предложение: выделенный floor domain/repository и API namespace, например `/api/tournaments/:id/floor` для безопасного публичного read DTO и `/api/admin/tournaments/:id/floor/*` для staff-команд. Не размещать рассадку в `tournament_operations` или `tournament_live_entries`: это не их домены. Конкретные URI и модульные границы — Phase 1 design review.

## Командная запись

Команды с `Idempotency-Key` и expected floor/table revision. Сервер повторно читает tournament status, source ownership, registration, attendance, entry/elimination и late-registration guard внутри транзакции. Нельзя считать открытие страницы, polling или повтор POST после таймаута подтверждением результата; повтор ключа возвращает исходный receipt.

Разделить business transaction и внешние эффекты через transactional outbox: floor state + audit + logical print job атомарны; агент получает job после commit. Poker Clock — только существующий интеграционный контур, не синхронизировать с ним floor без отдельного контракта.

## Чтение и публикация

Текущий staff console остаётся доступным/неизменённым в Shadow rollout. Новый staff UI получает floor snapshot/revision и события с серверной авторизацией. Player read API возвращает минимальный публичный DTO: table number, seat number, очередь, публичный nickname и время snapshot; ни actor, IDs, payments, internal status, SHADOW session или PII. Возможны polling/SSE, выбор между ними отложен; на любом disconnect показывается время последнего успешного snapshot и состояние stale.

## Разделение режимов

`OFF`: маршруты/данные нового floor не меняют существующую работу.
`SHADOW`: отдельные тестовые записи, отдельные таблицы или явный session namespace; чтение списка участников допускается только read-only. Запретить записи во все live repositories из SHADOW командного пути, включая транзакционную защиту на сервере.
`LIVE`: только будущий проектный режим, требующий отдельного owner approval и audited action; он не входит в Phase 1 и не кодируется в текущем Shadow Core.

Kill switch прекращает новые floor-команды и player публикацию, сохраняет event/audit/print history и переводит UI в read-only. Возврат к штатным инструментам требует сверки: registrations, attendance, live entries, rebuys/addons, eliminations, operations, PKO events, results. Автоматически откатывать уже сделанные реальные операции нельзя.

## Нефункциональные требования

Server-side tenant/tournament scope на каждом запросе; deny-by-default; CSRF защита mutation endpoints; минимальный DTO; rate limits на опасные команды; аудит не содержит лишних персональных/платёжных данных. Телефон Pit Boss без drag-and-drop. Ошибка печати — отдельный warning. Конфликт revision — refresh/reconcile, без last-write-wins для seating.

## Уточнение по review #6262258788

Phase 1 не использует предложенный ранее aggregate floor, связанный с турниром. Корень — отдельная `ShadowSession`; все child keys/FKs включают session. Нет canonical data reads кроме будущего явно одобренного read-only snapshot; первый UI работает только с synthetic fixtures. Server feature flag OFF by default принимает только OFF/SHADOW; LIVE не кодируется. Ни Poker Clock, Telegram, legacy integrations, print-agent, ни player-facing API не вызываются/публикуются.

Сессии и audit events не удаляются физически в Phase 1; retention policy пока не задана. Любое удаление должно позже иметь отдельную owner-approved retention процедуру, не cascade от canonical account/registration deletion. Mutations только Super Admin. Idempotency receipts serialized session lock, проверяются до revision; mismatch payload rejects. Swap all-or-nothing.
