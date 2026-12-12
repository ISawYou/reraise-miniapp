# Project Instructions

ReRaise is the Don't Worry Club website and Telegram Mini App. The current
production architecture is a Next.js application container on the VPS,
PostgreSQL on the shared Docker network, GitHub Actions, GHCR, Docker Compose,
Nginx, and local persistent avatar storage. Vercel and Supabase are retired.

## Production invariants

- `re-raise.ru` and the Telegram Mini App use the same application container.
- PostgreSQL is the only runtime database. Repository factories instantiate
  PostgreSQL implementations directly; there is no provider fallback.
- `DATABASE_PROVIDER=postgres` is an operational deployment invariant, not a
  selector. `DATABASE_URL` is only required at runtime, never during image build.
- GitHub Actions builds images on runners, publishes immutable SHA tags to
  GHCR, and promotes through the canonical Compose configuration under the
  shared production lock. Health is exposed at `/api/health`.
- Email OTP, Telegram `initData`, session signing, account linking, and player
  IDs must remain unchanged by infrastructure maintenance.
- Uploaded and synchronized avatars use local persistent storage. Do not remove
  the host bind mount or alter avatar URLs/storage behavior.
- Published files in `lib/db/migrations/` are immutable. Never rewrite, reorder,
  or delete an applied migration.
- Database tests must target explicitly disposable PostgreSQL only. Do not point
  tests or local commands at production.
- External services (Telegram, Resend, Google Sheets, Poker Clock, Finance) are
  independent integrations. Do not change their credentials or behavior during
  database-provider cleanup.
- Historical cutover reports are audit evidence. They are not instructions to
  restore or contact a retired Vercel/Supabase deployment.

See `docs/architecture.md`, `docs/REPOSITORY_LAYER_ARCHITECTURE.md`, and
`docs/LEGACY_INFRASTRUCTURE_CLEANUP.md` for current details.

## Graphify

В проекте используется Graphify (`python -m graphify`, пакет `graphifyy`) для построения графа кодовой базы: узлы, "god nodes", сообщества, связи между файлами. Граф лежит в `graphify-out/` **внутри этого проекта** — не путать с графом соседних проектов (`poker-app` и др.).

Текущая конфигурация:
- Graphify не подключён как MCP-сервер в этой конфигурации — это CLI-инструмент, вызывается напрямую командой `python -m graphify ...`.
- Граф строится и обновляется в AST-only режиме, без обращения к внешним LLM / OpenRouter — `graphify update .` не требует API-ключа и не тратит токены.
- `query` / `path` / `explain` читают уже построенный `graph.json` напрямую и не требуют дополнительной платной настройки.

Правила:
- Перед архитектурно значимыми изменениями сначала обращаться к существующему графу, а не сразу к grep/чтению файлов.
- Для поиска архитектурного контекста использовать `python -m graphify query "<question>"`, `python -m graphify path "<A>" "<B>"`, `python -m graphify explain "<concept>"` — эти команды работают без дополнительной платной настройки.
- Если `graphify-out/wiki/index.md` существует, использовать его для навигации вместо чтения исходников напрямую.
- `graphify-out/GRAPH_REPORT.md` читать только для широкого архитектурного обзора либо когда query/path/explain не дали достаточно контекста.
- После изменений, затрагивающих связи между модулями, выполнять `python -m graphify update .`.
- Не выполнять полную пересборку (`graphify extract`), если достаточно `graphify update .`.
- Всегда запускать Graphify из корня текущего проекта.
- Перед командой проверять текущий рабочий каталог, чтобы случайно не обновить граф соседнего проекта.
- Никогда не индексировать секреты и `.env.local` — Graphify по умолчанию их исключает (встроенный фильтр `.env*`, ключи, credentials, tokens), но не полагаться на это вслепую при добавлении новых типов секретных файлов.
- `graphify-out/` каждого проекта хранится внутри этого проекта и не переносится в общую папку.
