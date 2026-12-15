#!/bin/zsh
set -euo pipefail

export PATH="/opt/homebrew/bin:/opt/homebrew/opt/postgresql@16/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PG_BIN="/opt/homebrew/opt/postgresql@16/bin"
PGDATA="/private/tmp/reraise-player-experience-v3-2-pg"
PGPORT="56039"
APPPORT="3043"
LOG="/private/tmp/reraise-player-experience-v3-2-next.log"

cd "$ROOT"
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  "$PG_BIN/initdb" -D "$PGDATA" --auth-local=trust --auth-host=trust
fi
if ! "$PG_BIN/pg_ctl" -D "$PGDATA" status >/dev/null 2>&1; then
  "$PG_BIN/pg_ctl" -D "$PGDATA" -o "-h 127.0.0.1 -p $PGPORT" -l /private/tmp/reraise-player-experience-v3-2-pg.log start
fi
if ! "$PG_BIN/psql" "postgres://boss@127.0.0.1:$PGPORT/postgres" -Atc "SELECT 1 FROM pg_database WHERE datname='reraise_v3_2'" | rg -q '^1$'; then
  "$PG_BIN/createdb" -h 127.0.0.1 -p "$PGPORT" -U boss reraise_v3_2
fi

export DATABASE_PROVIDER=postgres
export DATABASE_URL="postgres://boss@127.0.0.1:$PGPORT/reraise_v3_2"
export SESSION_SECRET="v3-2-local-only-session-secret"
export NEXT_PUBLIC_APP_URL="http://127.0.0.1:$APPPORT"
export NEXT_PUBLIC_TELEGRAM_BOT_ID="123456"
export NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co"
export NEXT_PUBLIC_SUPABASE_ANON_KEY="v3-2-local-only-public-test-key"
export SUPABASE_SERVICE_ROLE_KEY="v3-2-local-only-server-test-key"
unset RERAISE_WINTER_EDITION || true

if [ ! -e node_modules ] && [ -d /Users/boss/Projects/reraise-miniapp/node_modules ]; then
  ln -s /Users/boss/Projects/reraise-miniapp/node_modules node_modules
fi
if [ ! -d node_modules ]; then
  echo "Install dependencies with npm ci, then open this file again."
  exit 1
fi
if [ ! -e node_modules/playwright ] && [ -d /private/tmp/reraise-trophy-implementation/node_modules/playwright ]; then
  ln -s /private/tmp/reraise-trophy-implementation/node_modules/playwright node_modules/playwright
fi
if [ ! -e node_modules/playwright ]; then
  echo "Local Playwright package is unavailable. See the preview README for the existing test-browser path."
  exit 1
fi
if curl -fsS "http://127.0.0.1:$APPPORT/api/health" >/dev/null 2>&1; then
  echo "Reusing the running local preview at http://127.0.0.1:$APPPORT"
  node tools/player-experience-v3-preview/open-preview.mjs
  exit 0
fi

npm run db:migrate
node tools/player-experience-v3-preview/seed.mjs
npm exec next -- build --webpack --debug-build-paths 'app/page.tsx,app/players/[id]/page.tsx,app/players/[id]/achievements/page.tsx,app/players/[id]/trophies/page.tsx,app/players/[id]/trophies/[format]/page.tsx,app/players/[id]/results/page.tsx,app/tournaments/page.tsx,app/tournaments/[id]/page.tsx,app/teams/page.tsx,app/teams/[id]/page.tsx,app/dealer/page.tsx,app/academy/page.tsx,app/leaderboard/page.tsx,app/faq/page.tsx,app/qualifications/[slug]/page.tsx,app/api/**/route.ts'
mkdir -p .next/standalone/.next
[ -d .next/standalone/.next/static ] || cp -R .next/static .next/standalone/.next/static
[ -d .next/standalone/public ] || cp -R public .next/standalone/public
if ! curl -fsS "http://127.0.0.1:$APPPORT/api/health" >/dev/null 2>&1; then
  (cd .next/standalone && nohup env -u RERAISE_WINTER_EDITION HOSTNAME=127.0.0.1 PORT="$APPPORT" DATABASE_PROVIDER="$DATABASE_PROVIDER" DATABASE_URL="$DATABASE_URL" SESSION_SECRET="$SESSION_SECRET" NEXT_PUBLIC_APP_URL="$NEXT_PUBLIC_APP_URL" NEXT_PUBLIC_TELEGRAM_BOT_ID="$NEXT_PUBLIC_TELEGRAM_BOT_ID" NEXT_PUBLIC_SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$NEXT_PUBLIC_SUPABASE_ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" node server.js > "$LOG" 2>&1 < /dev/null &)
fi
for attempt in {1..30}; do
  if curl -fsS "http://127.0.0.1:$APPPORT/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
if ! curl -fsS "http://127.0.0.1:$APPPORT/api/health" >/dev/null 2>&1; then
  echo "The local app did not become ready. See $LOG and /private/tmp/reraise-player-experience-v3-2-pg.log"
  exit 1
fi
node tools/player-experience-v3-preview/open-preview.mjs
