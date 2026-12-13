# Floor Control Phase 2 — локальная песочница

Phase 2 продолжает Shadow Core из PR #51 и работает только с отдельными `floor_shadow_*` таблицами. Страница `/admin/floor-control/shadow` не читает турнирный ростер. Скрипт создаёт локального синтетического администратора, новую Shadow-сессию и 45 фиктивных участников; 40 занимают места, остальные остаются в FIFO-очереди. Сессия не связана с настоящим турниром.

## Требования

- отдельная локальная PostgreSQL БД; имя БД должно содержать `dev`, `test` или `sandbox`;
- `DATABASE_URL` указывает только на `localhost`, `127.0.0.1` или `::1`;
- Node.js, npm и Chromium для Playwright.

Скрипт аварийно останавливается, если адрес БД не loopback или имя БД не похоже на dev/test/sandbox. Он создаёт случайный локальный session secret только для дочернего dev-сервера, читает из `.env.local` только `DATABASE_URL`, отказывается работать с файлом, содержащим другие настройки, запускает Next с минимальным списком переменных и проверяет наличие мигрированных Shadow-таблиц. Для legacy-модулей, которые создают Supabase-клиент при импорте, задаются инертные значения домена `.invalid`; все sandbox-запросы используют PostgreSQL. Миграции и конфигурацию окружений скрипт сам не меняет.

## Одноразовая PostgreSQL на Mac

На машине разработки доступны Homebrew `initdb`, `pg_ctl` и `createdb`. Из терминала проекта создайте отдельный data directory и локальную БД (loopback bind, только disposable данные):

```sh
PGDATA="${TMPDIR:-/tmp}/reraise-floor-shadow-pgdata"
initdb -D "$PGDATA" -U floor_sandbox --auth-local=trust --auth-host=trust
pg_ctl -D "$PGDATA" -o "-h 127.0.0.1 -p 55432" -l "${TMPDIR:-/tmp}/reraise-floor-shadow-pg.log" start
createdb -h 127.0.0.1 -p 55432 -U floor_sandbox reraise_floor_dev
export DATABASE_URL="postgres://floor_sandbox@127.0.0.1:55432/reraise_floor_dev"
export DATABASE_PROVIDER=postgres
npm run db:migrate
```

Если этот каталог уже существует, не запускайте повторно `initdb`; используйте существующую disposable БД. Остановить локальный сервер: `pg_ctl -D "$PGDATA" stop`. Не задавайте production URL и не копируйте production `.env`.

## Запуск

```sh
npm ci
npm install --no-save --package-lock=false @playwright/test
npx playwright install chromium
export DATABASE_URL="postgres://floor_sandbox@127.0.0.1:55432/reraise_floor_dev"
npm run floor:shadow:sandbox
```

`DATABASE_URL` можно задать в shell или в `.env.local`; не копируйте production `.env` или production URL. Скрипт запускает Next.js только на `127.0.0.1:3031`, открывает headed Chromium с подписанной локальной админской cookie и показывает тестовый зал. Закройте окно Chromium, чтобы завершить сервер.

URL: <http://127.0.0.1:3031/admin/floor-control/shadow>

Скрипт сохраняет два настоящих Chromium screenshot в `artifacts/floor-shadow-sandbox/`:

- `floor-shadow-1440x1000.png`
- `floor-shadow-390x844.png`

Сгенерированные артефакты не включаются в PR.

## Возможности Shadow UI

- карта столов с номерами мест, занятостью и именами synthetic игроков;
- стандартная конфигурация: 46 мест (один постоянный стол на 10 и четыре по 9); первые пять столов можно расширить до 50 мест;
- добавление отдельных столов, FIFO tickets, отметка тестового прихода, посадка, пересадка, swap и освобождение;
- предложение балансировки — только подсказка; каждый перенос отдельно подтверждается;
- вывод из зала только пустого стола с подтверждением. Стол остаётся в аудите и может быть открыт снова;
- история Shadow-команд и архивирование только для чтения.

Изменения применяются только к synthetic Shadow-сессии. LIVE-режима, входа в настоящий турнир, live seating и печати из этой страницы нет.

## Интегрированная песочница с четырьмя ролями

Для раздельных локальных браузерных сессий Super Admin, Front Desk, Pit Boss и Dealer используйте отдельную disposable БД. На macOS можно запустить `OPEN_FLOOR_CONTROL_DEMO.command` двойным щелчком из Finder; он задаёт только локальную тестовую БД и открывает Chromium, не читая `.env.local`.

```sh
export DATABASE_URL="postgres://floor_sandbox@127.0.0.1:55432/reraise_floor_dev"
export DATABASE_PROVIDER=postgres
npm run floor:shadow:integrated-sandbox
```

Команда принимает только loopback URL к БД с именем `dev`, `test` или `sandbox`, создаёт 45 синтетических участников, локальные staff-аккаунты и истекающие через 8 часов grants. Dealer получает доступ только к одному назначенному столу. В сессии будет 40 занятых мест и 5 участников в FIFO; Pit Boss увидит полный завершённый synthetic PKO ledger на текущих серверных правилах (45 входов, 10 очков стартового баунти, 44 KO, выплата победителю и нулевой остаток). Запуск подтверждает сохранность баланса; он не печатает и не обращается к live tournament API. Откроется Chromium с четырьмя отдельными подписанными контекстами (не production/Telegram-сессиями):

- Super Admin: `http://127.0.0.1:3032/admin/floor-control/shadow`
- Front Desk: `http://127.0.0.1:3032/admin/floor-control/shadow/staff`
- Pit Boss: `http://127.0.0.1:3032/admin/floor-control/shadow/staff`
- Dealer: `http://127.0.0.1:3032/dealer/shadow-floor`

Скрипт сохраняет отдельные desktop/mobile PNG в `artifacts/floor-shadow-sandbox/`. Закройте Chromium для остановки сервера. Это локальная функциональная демонстрация; сценарии авторизации и изоляции дополнительно выполняются в disposable PostgreSQL GitHub Actions. Не переносите локальные grants или данные в рабочие турниры.

Пошаговый сценарий и клики для owner demo находятся в [INTEGRATED_DEMO_WALKTHROUGH.md](./INTEGRATED_DEMO_WALKTHROUGH.md). Для интерактивного first-entry/re-entry сценария Super Admin создаёт новую Shadow-сессию и выдаёт новые временные grants; завершённый 45-player пример остаётся неизменной историей.

## Следующие изолированные этапы

1. **Print agent/jobs:** локальный агент, устойчивый job ID, очередь, повтор, статусы `pending/queued/confirmed/unknown`; печать не должна менять результат посадки.
2. **Front Desk + Pit Boss:** отдельные рабочие экраны для синтетической сессии, разные разрешения действий, проверка конфликтов с version/revision.
3. **Dealer:** table-scoped read-only/разрешённые действия; недоступны payroll и другие столы.
4. **PKO sandbox:** адаптер на основании канонических PKO event/rules, но отдельные фиктивные session-ledger данные; не переиспользовать live tournament ID и не посылать live-команды.
5. **Lifecycle simulation:** регистрация → приход → очередь → посадка → тестовые перемещения → завершение/архив; контроль целостности и полный replay синтетических событий.

Каждый следующий этап требует отдельного review. Этот sandbox не активирует Phase 1/Shadow в production и не разрешает LIVE.
