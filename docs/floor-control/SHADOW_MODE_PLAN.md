# Shadow mode и изоляция (Phase 1)

## Mode contract

- **OFF:** штатные операции работают без floor side effects; feature unavailable.
- **SHADOW:** закрытая песочница только для Super Admin. Synthetic fixtures — единственный initial input. Любой roster snapshot возможен лишь отдельной будущей согласованной командой, явно, в read-only и с минимальным DTO; automatic import/sync запрещён. Все тестовые состояние и audit session-scoped.
- **LIVE:** значения, API и UI для него в Phase 1 не существует. Feature flag допускает только OFF или SHADOW.

Server-side feature flag выключен по умолчанию. Конфигурация разрешает только `OFF` или `SHADOW`; неизвестное значение и `LIVE` fail closed. Нельзя включить режим через query/client flag. SHADOW mutation handler работает только с shadow repositories и session ID; в shadow schema нет canonical IDs/FKs. SHADOW principal не имеет пути к update/insert/delete live registration, attendance, rebuy, elimination, operation, PKO, result, rating, achievements, dealer payroll или Poker Clock. Нет вызовов legacy sync, Telegram, Poker Clock и print job.

## Изоляция snapshot

Phase 1 начинает с синтетических participants и не читает реальный roster. Если позднее одобрят roster snapshot, он read-only, с явной кнопкой/actor/audit, source version/time и minimal public nicknames; данные копируются в отдельный session scope, никакой sync назад. PII и внутренние IDs не копировать.

Использовать отдельные shadow tables с `session_id` в composite PK/FK на каждом дочернем объекте. Никаких shared live active rows и FK к canonical registration/player. Events и receipts не удаляются каскадом при изменении canonical данных. Время/политика retention для закрытых shadow sessions остаётся owner decision; до его утверждения удаление disabled, архивирование — soft status.

## Gates

До любого Shadow pilot обязательны: реальные migration chain на disposable PostgreSQL; integration/concurrency/rollback/cross-session tests; проверка таблиц canonical до/после; authorization tests; audit зависимостей маршрутов; CI PASS. Только после этого owner может отдельно разрешить Shadow pilot. LIVE вне Phase 1 и не разрешается этим документом.

## Kill switch and recovery

Kill switch возвращает server flag в OFF; все shadow mutations отвергаются, UI read-only/недоступен, events и receipts сохраняются. SHADOW не имеет реальных эффектов, поэтому canonical reconciliation не требуется. Session retention/deletion policy решается владельцем; запрещено каскадно удалять аудит. Любой будущий LIVE incident требует отдельного runbook и approval, не описывается как rollback данных Phase 1.
