# Phase 1 local QA (только disposable окружение)

Shadow Core никогда не должен подключаться к рабочей или production базе. Для PostgreSQL тестов нужны Docker и отдельный пустой PostgreSQL 16:

```sh
docker run --rm --name reraise-floor-shadow-pg \
  -e POSTGRES_USER=reraise \
  -e POSTGRES_PASSWORD=test-only-password \
  -e POSTGRES_DB=reraise \
  -p 5432:5432 postgres:16-alpine
```

Во втором терминале применить полный миграционный chain именно к этому локальному контейнеру и запустить focused integration/auth tests:

```sh
export DATABASE_PROVIDER=postgres
export DATABASE_URL=postgres://reraise:test-only-password@localhost:5432/reraise
export FLOOR_SHADOW_POSTGRES_TEST_URL="$DATABASE_URL"
export FLOOR_SHADOW_DISPOSABLE_DATABASE=true
npm run db:migrate
npx vitest run \
  lib/repositories/floor-shadow/__tests__/PostgresShadowFloorRepository.postgres.test.ts \
  lib/__tests__/floor-shadow-authorization.test.ts \
  features/__tests__/floor-shadow.test.ts
```

Integration test guard требует явный `FLOOR_SHADOW_DISPOSABLE_DATABASE=true`, loopback host, database `reraise`, user `reraise`; он не читает обычный `.env.local` как источник тестового URL.

Browser QA в Chromium, без production API:

```sh
npm install --no-save --package-lock=false @playwright/test
npx playwright install chromium
npx playwright test --config tests/floor-shadow-browser/playwright.config.mjs
```

Browser harness поднимает изолированную Vite страницу с настоящим `ShadowFloorScreen`, а API ответы подменяет синтетической fixture. Он проверяет 390×844, 1024×768 и 1440×900, действия arrival → FIFO queue → explicit seat-next и горизонтальный overflow. Screenshots создаются в `test-results/`.

Для ручного локального запуска UI нужна авторизованная роль `admin` и отдельная disposable база после migration chain. Установите `RERAISE_SHADOW_FLOOR_ENABLED=true` только в локальном процессе. По умолчанию флаг отсутствует и выключен. Не включайте его на production; тестовые sessions retained в своей базе и не имеют штатного физического удаления.
