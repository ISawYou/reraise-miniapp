# Доменная модель (Phase 0 proposal; SHADOW уточнения по owner review)

## ERD

```mermaid
erDiagram
  SHADOW_SESSION ||--o{ SHADOW_TABLE : contains
  SHADOW_TABLE ||--|{ SHADOW_SEAT : defines
  SHADOW_SESSION ||--o{ SHADOW_PARTICIPANT : contains
  SHADOW_PARTICIPANT ||--|| SHADOW_PLACEMENT : has_current_state
  SHADOW_SEAT ||--o| SHADOW_PLACEMENT : occupied_by
  SHADOW_TABLE ||--o{ SHADOW_PLACEMENT : hosts
  SHADOW_SESSION ||--o{ SHADOW_EVENT : audits
  SHADOW_SESSION ||--o{ IDEMPOTENCY_RECEIPT : owns
```

В Phase 1 есть только `SHADOW_SESSION` и синтетические участники; `tournament_id`, canonical `registration_id`, canonical entry IDs и `player_id` отсутствуют. Синтетический participant/entry — тестовая сущность, не игровой вход. Нет canonical roster import, регистрации, посещаемости или re-entry semantics. Будущая LIVE модель должна быть отдельно спроектирована и не наследуется автоматически из этой схемы.

## Предлагаемые сущности

- **ShadowSession:** `id`, `created_by`, `status`, `revision`, timestamps. Session не привязана к tournament row; несколько независимых сессий могут существовать одновременно.
- **ShadowTable:** `(session_id, table_id)` composite PK, per-session `table_number`, `capacity_limit` (9 или 10), state open/closed, revision. Число столов не ограничивается кодом. Начальная конфигурация: 5 столов; один owner-configured постоянный 10-seat table, остальные 9-seat. Стол можно расширить до 10.
- **ShadowSeat:** `(session_id, table_id, seat_number)` PK, `enabled`; composite FK `(session_id, table_id)`. Нельзя выключить занятое место; постоянное место 10 у выбранного стола не выключается.
- **ShadowParticipant:** `(session_id, participant_id)` PK, synthetic `display_name`, participant number, `created_at`; unique `(session_id, participant_number)`. Никаких реальных IDs или PII.
- **ShadowPlacement:** одна текущая строка `(session_id, participant_id)`, state `unseated|queued|seated`, optional table+seat, постоянный ticket number, отдельная текущая позиция FIFO. Ticket определяется порядком arrival simulation и сохраняется при повторной постановке; позиция считается только среди ожидающих. CHECK требует ровно одно из queued/seated; composite FK в session participant и seat. Partial unique `(session_id, table_id, seat_number)` для seated; одна строка на участника исключает место одновременно с активной очередью.
- **ShadowEvent:** append-only `(session_id, sequence)` PK, event id, actor, action, safe before/after payload, timestamp. FK only to same-session entities; retention/deletion не каскадирует от canonical player/registration, поскольку таких FK нет.
- **IdempotencyReceipt:** `(session_id, actor_id, idempotency_key)` unique; `command`, canonical normalized payload hash, response JSON, event sequence and timestamps. Same key with different actor/command/hash rejects; exact retry returns original response.
- **No Phase 1 print/dealer/capability tables:** printer jobs, dealer assignments and tournament-scoped grants are later phases. Phase 1 is Super Admin only. Feature OFF/SHADOW lives in server config; LIVE has no representable value/path.

## Связи и ограничения

Canonical registrations, attendance, live entries, rebuy, eliminations, operations, results, PKO and Poker Clock are not read or written by Phase 1. Shadow schema has no cross-session reference and no canonical FK, so canonical player deletion cannot cascade into test events. Current session participant unique enforces at most one placement per participant; its CHECK plus one current row enforces queued XOR seated; composite FKs enforce same-session table/seat boundaries.

Обязательные Phase 1 DB invariants: одно назначение на physical seat; один synthetic participant — максимум одно состояние; одно состояние может быть только `queued XOR seated` (или `unseated`); participant/table/seat принадлежат одной session; queue ticket уникален в session; session sequence/event/idempotency receipt уникальны; закрытый стол и выключенное место нельзя занять. CHECK/unique/composite FKs плюс triggers где constraint требует чтения связанного состояния. Canonical registration/elimination/re-entry checks отсутствуют, поскольку с ними shadow core не связан.

## State diagrams

```mermaid
stateDiagram-v2
  [*] --> NotArrived
  NotArrived --> Arrived: simulate arrival
  Arrived --> Queued: staff puts into FIFO queue
  Arrived --> Seated: staff assigns free enabled seat
  Queued --> Seated: staff confirms seat-next for queue head
  Seated --> Seated: staff move/swap transaction
  Seated --> Arrived: staff releases seat
  Queued --> Arrived: staff removes from physical queue
```

Переходы относятся только к synthetic sandbox. `seat-next` адресует head FIFO и требует явного staff confirmation; освобождение места лишь показывает кандидата, но не запускает этот переход автоматически. Бизнес-смысл registration/re-entry здесь отсутствует.

## Transaction boundaries and contention

Любая mutation сериализуется блокировкой строки ShadowSession `FOR UPDATE`; порядок далее participant, table, seat. В одной транзакции: receipt lookup, actor/session authorization, expected revision, mutation, revision increment, append-only event, immutable receipt. Receipt lookup выполняется до проверки stale revision; payload mismatch отклоняется. Уникальные ограничения — финальная защита от гонки. Swap атомарен целиком. Массовое расформирование — Phase 2, all-or-nothing; capacity shortage отклоняет весь план без тихой постановки в очередь. Печать jobs и external effects в Phase 1 отсутствуют.

Расформирование стола, когда будет добавлено в Phase 2, сначала транзакционно резервирует все целевые места и записывает полный план; если хотя бы одного места не хватает — rollback без автоматического queue fallback. Print outbox отсутствует в Phase 1.
