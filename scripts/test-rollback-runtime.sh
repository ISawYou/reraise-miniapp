#!/usr/bin/env bash
# Real container compatibility check against an isolated disposable PostgreSQL.
set -Eeuo pipefail
: "${ROLLBACK_IMAGE_REF:?set to the last production image SHA reference}"

NETWORK="reraise-rollback-test-$RANDOM-$$"
PG="reraise-rollback-pg-$RANDOM-$$"
OLD_APP="reraise-rollback-old-$RANDOM-$$"
NEW_APP="reraise-rollback-new-$RANDOM-$$"
REPRO_PROJECT="reraise-image-id-repro-$RANDOM-$$"
REPRO_DIR="$(mktemp -d)"
DB_PASSWORD="synthetic-test-password"
DATABASE_URL="postgres://postgres:${DB_PASSWORD}@${PG}:5432/reraise"
cleanup() {
  RERAISE_IMAGE="$ROLLBACK_IMAGE_REF" docker compose -p "$REPRO_PROJECT" -f "$REPRO_DIR/docker-compose.yml" down --remove-orphans >/dev/null 2>&1 || true
  docker rm -f "$NEW_APP" "$OLD_APP" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  rm -rf "$REPRO_DIR"
}
trap cleanup EXIT

docker network create "$NETWORK" >/dev/null
docker run -d --name "$PG" --network "$NETWORK" --network-alias postgres \
  -e POSTGRES_PASSWORD="$DB_PASSWORD" -e POSTGRES_DB=reraise \
  --health-cmd='pg_isready -U postgres -d reraise' --health-interval=2s --health-timeout=3s --health-retries=30 \
  postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do
  [ "$(docker inspect --format '{{.State.Health.Status}}' "$PG")" = healthy ] && break
  sleep 2
done
[ "$(docker inspect --format '{{.State.Health.Status}}' "$PG")" = healthy ] || { echo 'Disposable PostgreSQL did not become healthy' >&2; exit 1; }

docker build --target migrator -t reraise-rollback-test:migrator . >/dev/null
docker run --rm --network "$NETWORK" -e DATABASE_PROVIDER=postgres -e DATABASE_URL="$DATABASE_URL" \
  reraise-rollback-test:migrator >/dev/null

# Exercise the old production image with its legacy-compatible environment
# plus PostgreSQL. All values below are synthetic and are not logged.
docker pull "$ROLLBACK_IMAGE_REF" >/dev/null
export RERAISE_IMAGE="$ROLLBACK_IMAGE_REF"

# Reproduce the exact Compose metadata transition used by recovery: first use
# the immutable SHA tag, then recreate the same image by its sha256 image ID.
cat > "$REPRO_DIR/docker-compose.yml" <<'YAML'
services:
  app:
    image: ${RERAISE_IMAGE}
    entrypoint: ["node", "-e", "setInterval(() => {}, 1000)"]
YAML
RERAISE_IMAGE="$ROLLBACK_IMAGE_REF" docker compose --project-directory "$REPRO_DIR" -p "$REPRO_PROJECT" \
  -f "$REPRO_DIR/docker-compose.yml" up -d >/dev/null
REPRO_CONTAINER="$(RERAISE_IMAGE="$ROLLBACK_IMAGE_REF" docker compose --project-directory "$REPRO_DIR" -p "$REPRO_PROJECT" -f "$REPRO_DIR/docker-compose.yml" ps -q app)"
TAG_CONFIG_IMAGE="$(docker inspect --format '{{.Config.Image}}' "$REPRO_CONTAINER")"
OLD_IMAGE_ID="$(docker inspect --format '{{.Image}}' "$REPRO_CONTAINER")"
[ "$TAG_CONFIG_IMAGE" = "$ROLLBACK_IMAGE_REF" ] || { echo 'Tagged compose Config.Image did not preserve the release SHA reference' >&2; exit 1; }
docker compose --project-directory "$REPRO_DIR" -p "$REPRO_PROJECT" -f "$REPRO_DIR/docker-compose.yml" down >/dev/null
RERAISE_IMAGE="$OLD_IMAGE_ID" docker compose --project-directory "$REPRO_DIR" -p "$REPRO_PROJECT" \
  -f "$REPRO_DIR/docker-compose.yml" up -d >/dev/null
REPRO_CONTAINER="$(RERAISE_IMAGE="$OLD_IMAGE_ID" docker compose --project-directory "$REPRO_DIR" -p "$REPRO_PROJECT" -f "$REPRO_DIR/docker-compose.yml" ps -q app)"
ID_CONFIG_IMAGE="$(docker inspect --format '{{.Config.Image}}' "$REPRO_CONTAINER")"
if [ "$ID_CONFIG_IMAGE" != "$OLD_IMAGE_ID" ]; then
  echo "Unexpected Config.Image after image-ID recreate: $ID_CONFIG_IMAGE" >&2
  exit 1
fi
echo "PASS real Docker Compose Config.Image changes from SHA ref to image ID after ID-based recreate"

docker run -d --name "$OLD_APP" --network "$NETWORK" -e PORT=3000 \
  -e NEXT_PUBLIC_TELEGRAM_BOT_ID=synthetic-bot -e NEXT_PUBLIC_APP_URL=https://example.invalid \
  -e DATABASE_PROVIDER=postgres -e DATABASE_URL="$DATABASE_URL" \
  -e SESSION_SECRET=synthetic-session-secret -e TELEGRAM_BOT_TOKEN=synthetic-telegram-token \
  -e RESEND_API_KEY=synthetic-resend-key -e EMAIL_FROM=synthetic@example.invalid \
  -e NEXT_PUBLIC_SUPABASE_URL=https://legacy.invalid -e NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-anon-key \
  -e SUPABASE_SERVICE_ROLE_KEY=synthetic-service-key "$ROLLBACK_IMAGE_REF" >/dev/null

wait_health() {
  local name="$1"
  for _ in $(seq 1 60); do
    if docker exec "$name" wget --spider -q http://127.0.0.1:3000/api/health; then return 0; fi
    local status
    status="$(docker inspect --format '{{.State.Status}}' "$name" 2>/dev/null || true)"
    [ "$status" = running ] || { echo "$name exited before health verification" >&2; return 1; }
    sleep 2
  done
  echo "$name did not pass /api/health" >&2
  return 1
}
wait_health "$OLD_APP"
echo 'PASS actual rollback image with synthetic legacy-compatible variables and disposable PostgreSQL'
docker rm -f "$OLD_APP" >/dev/null

# The candidate runs with retired-provider variables absent.
docker build --target runner -t reraise-rollback-test:candidate \
  --build-arg NEXT_PUBLIC_TELEGRAM_BOT_ID=synthetic-bot \
  --build-arg NEXT_PUBLIC_APP_URL=https://example.invalid . >/dev/null
docker run -d --name "$NEW_APP" --network "$NETWORK" -e PORT=3000 \
  -e NEXT_PUBLIC_TELEGRAM_BOT_ID=synthetic-bot -e NEXT_PUBLIC_APP_URL=https://example.invalid \
  -e DATABASE_PROVIDER=postgres -e DATABASE_URL="$DATABASE_URL" \
  -e SESSION_SECRET=synthetic-session-secret -e TELEGRAM_BOT_TOKEN=synthetic-telegram-token \
  -e RESEND_API_KEY=synthetic-resend-key -e EMAIL_FROM=synthetic@example.invalid \
  reraise-rollback-test:candidate >/dev/null
wait_health "$NEW_APP"
echo 'PASS candidate image without Supabase variables and with disposable PostgreSQL'
