# Права персонала

## Целевая матрица (предложение; не меняет текущие права)

| Capability, ограниченный tournament | Front Desk | Pit Boss | Dealer | Super Admin |
|---|---:|---:|---:|---:|
| Смотреть staff floor / очередь | Да | Да | Только назначенный стол | Да |
| Отметить приход существующим разрешённым потоком | Да | Да | Нет | Да |
| Выдать физический queue ticket | Да | Да | Нет | Да |
| Посадить eligible entry | Да, только свободное место/простая посадка | Да | Нет | Да |
| Перевод / swap / закрытие / dissolve | Нет | Да | Нет | Да |
| Подтвердить предложенный rebalance | Нет | Да | Нет | Да |
| Dealer table assignment | Нет | Да, по утверждённой политике | Нет | Да |
| Подтверждение места / KO (будущий этап) | Нет | Да | Только своего стола, ограниченно | Да |
| Mode / capability grants / audit review | Нет | Нет | Нет | Да |

Слово «Да» означает только целевое capability, не существующую привилегию. Начальная версия может свести Front Desk/Pit Boss к уже существующему `operator` с узкими отдельными grants; Super Admin остаётся `admin`. Dealer сейчас — designation отдельно от `players.role`, а не global role. Не назначать dealer `operator` ради нового UI.

## Enforcement

Каждый mutation: подписанный серверный actor, активный account, grant для конкретного tournament и действия, ресурс в том же tournament, tournament floor mode допускает запись, expected revision, audit. Все deny-by-default; UI скрытие — только UX. Проверки проходят до и внутри repository transaction, где меняется состояние. Проверить cross-tournament ID substitution и отозванный/истёкший grant.

Текущая опора: `middleware.ts` + точный `lib/admin-permissions.ts` allowlist для operator, `lib/admin-auth.ts::assertServerActorRole`, а также локальные проверки ролей в чувствительных repository/feature paths (например PKO repository). Новые endpoints потребуют одновременно allowlist review и service-level checks; не добавлять wildcard и не расширять global role.

Audit: actor ID, tournament/floor, capability, command, target resource, before/after-safe summary, reason при override, request/idempotency ID, timestamp, outcome. Audit неизменяемый для обычного staff; исправление — новая compensating event, не перезапись прошлой истории.

Нерешено владельцем: кто выдаёт Front Desk/Pit Boss grants, срок grant, наличие второго подтверждения для swap/dissolve/override, действия дилера при сетевой потере.

## Решение для Phase 1

Phase 1 sandbox доступен только Super Admin (`admin`) через отдельную server-side проверку. `operator`, Front Desk, Pit Boss и Dealer не получают shadow доступ и продолжают пользоваться существующей админкой. Это не меняет global roles или allowlist. Future capability table выше — план для последующих фаз, не реализация Phase 1.
