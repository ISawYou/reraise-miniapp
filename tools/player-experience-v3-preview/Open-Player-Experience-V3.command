#!/bin/zsh
set -euo pipefail

export PATH="/opt/homebrew/bin:/opt/homebrew/opt/postgresql@16/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PG_BIN="/opt/homebrew/opt/postgresql@16/bin"
PGDATA="/private/tmp/reraise-player-experience-v3-pg"
PGPORT="56037"
APPPORT="3036"
LOG="/private/tmp/reraise-player-experience-v3-next.log"

cd "$ROOT"
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  "$PG_BIN/initdb" -D "$PGDATA" --auth-local=trust --auth-host=trust
fi
if ! "$PG_BIN/pg_ctl" -D "$PGDATA" status >/dev/null 2>&1; then
  "$PG_BIN/pg_ctl" -D "$PGDATA" -o "-h 127.0.0.1 -p $PGPORT" -l /private/tmp/reraise-player-experience-v3-pg.log start
fi
if ! "$PG_BIN/psql" "postgres://boss@127.0.0.1:$PGPORT/postgres" -Atc "SELECT 1 FROM pg_database WHERE datname='reraise_v3'" | rg -q '^1$'; then
  "$PG_BIN/createdb" -h 127.0.0.1 -p "$PGPORT" -U boss reraise_v3
fi

export DATABASE_PROVIDER=postgres
export DATABASE_URL="postgres://boss@127.0.0.1:$PGPORT/reraise_v3"
export SESSION_SECRET="v3-local-only-session-secret"
export NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co"
export NEXT_PUBLIC_SUPABASE_ANON_KEY="v3-local-only-public-test-key"
export SUPABASE_SERVICE_ROLE_KEY="v3-local-only-server-test-key"
export NEXT_PUBLIC_APP_URL="http://127.0.0.1:$APPPORT"
export NEXT_PUBLIC_TELEGRAM_BOT_ID="123456"
export RERAISE_WINTER_EDITION=false

npm run db:migrate
node tools/player-experience-v3-preview/seed.mjs
if [ ! -f .next/standalone/server.js ]; then npm run build; fi
mkdir -p .next/standalone/.next
[ -d .next/standalone/.next/static ] || cp -R .next/static .next/standalone/.next/static
[ -d .next/standalone/public ] || cp -R public .next/standalone/public
if ! curl -fsS "http://127.0.0.1:$APPPORT/api/health" >/dev/null 2>&1; then
  (cd .next/standalone && nohup env HOSTNAME=127.0.0.1 PORT="$APPPORT" DATABASE_PROVIDER="$DATABASE_PROVIDER" DATABASE_URL="$DATABASE_URL" SESSION_SECRET="$SESSION_SECRET" NEXT_PUBLIC_SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$NEXT_PUBLIC_SUPABASE_ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" NEXT_PUBLIC_APP_URL="$NEXT_PUBLIC_APP_URL" NEXT_PUBLIC_TELEGRAM_BOT_ID="$NEXT_PUBLIC_TELEGRAM_BOT_ID" RERAISE_WINTER_EDITION=false node server.js > "$LOG" 2>&1 < /dev/null &)
fi
for attempt in {1..30}; do
  if curl -fsS "http://127.0.0.1:$APPPORT/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
if ! curl -fsS "http://127.0.0.1:$APPPORT/api/health" >/dev/null 2>&1; then
  echo "The local app did not become ready. See $LOG and /private/tmp/reraise-player-experience-v3-pg.log"
  exit 1
fi
if [ ! -e node_modules/playwright ] && [ -d /private/tmp/reraise-trophy-implementation/node_modules/playwright ]; then
  ln -s /private/tmp/reraise-trophy-implementation/node_modules/playwright node_modules/playwright
fi
if [ ! -e node_modules/playwright ]; then
  echo "Local Playwright package is unavailable. Set up an existing Playwright installation before opening the preview."
  exit 1
fi
node tools/player-experience-v3-preview/open-preview.mjs
