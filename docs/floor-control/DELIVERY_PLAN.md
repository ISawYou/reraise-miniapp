# Delivery plan

Каждый этап — отдельный небольшой PR, owner review и отдельно разрешённый выпуск. Перейти дальше можно только после проверки acceptance gates; Phase 0 не включает автоматический переход.

| PR/этап | Содержимое | Зависимости и gate | Rollback |
|---|---|---|---|
| Phase 0 (этот PR) | Продукт, аудит, domain, auth, shadow, print, UX, tests, решения | Только docs review; никаких runtime/data changes | Закрыть PR/удалить документы, приложение не менялось |
| Phase 1 — Shadow core | Изолированная схема/feature mode, столы, места, очередь, events, тестовые назначения | Утверждены модель, isolation proof, permissions; migrations review; disposable PG concurrency/rollback tests | Kill switch отключает shadow UI/API; тестовая область остаётся для audit |
| Phase 2 — Shadow UX | Pit Boss планшет/phone, карта, очередь, audit, rebalance suggestions, confirmation | Phase 1 acceptance; browser QA 390/1024/1440 | Откат UI; теневая запись остаётся отдельной |
| Phase 3 — Controlled live seating | Один турнир, admission/arrival integration, seating+queue, public read-only view | Отдельный owner approval; проверены registration, capacity, cutoff, re-entry; персонал обучен; безопасное окно и сверка | Выключить floor commands/public view; вручную сверить floor против canonical registration/attendance/entries; не удалять events |
| Phase 4 — Ticket printing | Agent pairing, queue/outbox, XP-365B, тестовая печать, recovery | ОС/firmware/режим/носитель подтверждены; бумага/offline/uncertain сценарии | Отключить agent, перейти на ручной ticket; seat transaction остаётся committed |
| Phase 5 — Dealer interface | Назначение по столам, сверка посадки, ограниченные actions | Tournament grants для dealer утверждены; cross-table tests; не давать global operator/admin | Отозвать grants; Pit Boss продолжает штатный workflow |
| Phase 6 — PKO operational UX | Столовые быстрые KO/split/re-entry/corrections поверх существующего ledger | Проверка dual-writer, revision/void dependencies, полная сверка существующего ledger; согласование physical bounty chip procedure | Отключить новый UX; ledger и append-only audit остаются, исправления только canonical workflow |

Порядок Phase 3 и Phase 4 можно поменять; печать не должна задерживать безопасную регистрацию/посадку. Dealer UI лучше после того, как назначение столов стабилизировано. Физические bounty-фишки — операционная гипотеза, не техническая предпосылка PKO ledger.

## Release gates каждого live этапа

Проверить migration diff/hash и upgrade на disposable PostgreSQL; authorization матрицу; concurrency/idempotency; rollback application/config без удаления событий; метрики и incident owner; браузерные размеры и реальные устройства. Никаких live турниров в качестве тестовых данных. Переключение LIVE — отдельный явный action с tournament id и audit.

## Пересмотренный порядок и обязательные gates

PR #50 остаётся documentation-only и не merge/deploy. Phase 1 — отдельный stacked Draft PR от обновлённого reviewed документационного SHA. Shadow core использует 5 столов (46 standard / 50 current max), synthetic players, Super Admin only. Полный PostgreSQL 16 migration chain, FK/isolation/concurrency/rollback tests и canonical tables unchanged обязательны до любого sandbox pilot; не только до LIVE. Server mode только OFF/SHADOW. Print agent и Dealer UI не входят.

Независимый срочный follow-up: PKO UX hotfix в существующей админской консоли отдельным PR, без зависимости от Shadow Core/Dealer UI и без изменения PKO ledger, rating или accounting.

Front Desk environment подтверждён: Windows обычный browser, USB XP-365B, adhesive labels; разработка hardware test на macOS. Local print-agent предпочтителен для future phase, но firmware/mode/cutter/continuous paper не подтверждены. Физическая печать не gate Phase 1.
