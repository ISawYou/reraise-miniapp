#!/usr/bin/env bash
# Read-only production release gates. Run from the canonical Production Diagnostics workflow.
set -Eeuo pipefail

fail() {
  echo "STOP: $*" >&2
  exit 1
}

[ -n "$EXPECTED_SHA" ] || fail "Missing expected source SHA."
[ -n "$EXPECTED_MIGRATION_CHAIN_B64" ] || fail "Missing migration manifest."
[ -n "$EXPECTED_MIGRATION_COUNT" ] || fail "Missing expected migration count."
[[ "$EXPECTED_SHA" =~ ^[0-9a-f]{40}$ ]] || fail "Invalid expected source SHA."
[[ "$EXPECTED_MIGRATION_CHAIN_B64" =~ ^[A-Za-z0-9+/=]+$ ]] || fail "Invalid migration manifest encoding."
[[ "$EXPECTED_MIGRATION_COUNT" =~ ^[0-9]+$ ]] || fail "Invalid expected migration count."

EXPECTED_CHAIN="$(printf '%s' "$EXPECTED_MIGRATION_CHAIN_B64" | base64 --decode)" || fail "Could not decode migration manifest."
EXPECTED_LINES="$(printf '%s\n' "$EXPECTED_CHAIN" | awk 'END { print NR }')"
[ "$EXPECTED_LINES" = "$EXPECTED_MIGRATION_COUNT" ] || fail "Migration manifest count mismatch."

APP_DIR=/opt/reraise
DB_CONTAINER=poker-clock-db
DB_NAME=reraise
DB_USER=reraise
IMAGE=ghcr.io/isawyou/re-raise
LOCK_PATH=/var/lock/poker-production.lock
BACKUP_ROOT="$HOME/reraise-backups/postgresql"
PAIR_TOOL="$APP_DIR/rollback-pair.py"
MAX_BACKUP_AGE_SECONDS=86400

docker_bounded() {
  timeout --signal=TERM --kill-after=3s 12s docker "$@"
}

compose_bounded() {
  local image="$1" compose_file="$2"
  shift 2
  timeout --signal=TERM --kill-after=3s 15s env RERAISE_IMAGE="$image" \
    docker compose --project-directory "$APP_DIR" -f "$compose_file" "$@"
}

psql_read_only() {
  docker_bounded exec -i "$DB_CONTAINER" \
    psql -X -q -A -t -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME"
}

[ -f "$LOCK_PATH" ] || fail "Shared VPS lock file is missing."
exec 9< "$LOCK_PATH"
flock -n -x 9 || fail "Shared VPS lock is held by another production operation."
echo "shared_lock=available; diagnostics holds it for the bounded read-only checks"

docker_version="$(docker_bounded info --format '{{.ServerVersion}}')" || fail "Docker API did not respond."
[ -n "$docker_version" ] || fail "Docker API returned no server version."
echo "docker_api=responsive"

for container in re-raise poker-clock-db poker-clock; do
  docker_bounded inspect "$container" >/dev/null 2>&1 || fail "Required container '$container' was not found."
  status="$(docker_bounded inspect "$container" --format '{{.State.Status}}')" || fail "Could not inspect '$container'."
  health="$(docker_bounded inspect "$container" --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}')" || fail "Could not read health for '$container'."
  [ "$status" = running ] && [ "$health" = healthy ] || fail "Container '$container' is not healthy (status=$status health=$health)."
  echo "container=$container status=running health=healthy"
done

[ -f "$PAIR_TOOL" ] || fail "Rollback pair validator is missing."
[ ! -e "$APP_DIR/.deploy-recovery-state" ] || fail "Interrupted deployment recovery marker is present."
[ ! -e "$APP_DIR/docker-compose.rollback.yml" ] || fail "Interrupted deployment Compose backup is present."
if docker_bounded image inspect "$IMAGE:deploy-recovery" >/dev/null 2>&1; then
  fail "Interrupted deployment recovery image tag is present."
fi
echo "interrupted_recovery=none"

app_image_id="$(docker_bounded inspect re-raise --format '{{.Image}}')" || fail "Could not read the running application image ID."
app_config_image="$(docker_bounded inspect re-raise --format '{{.Config.Image}}')" || fail "Could not read the running application image reference."
app_tags="$(docker_bounded image inspect "$app_image_id" --format '{{json .RepoTags}}')" || fail "Could not inspect tags for the running application image."
running_sha="$(python3 - "$IMAGE" "$app_config_image" "$app_tags" <<'PY'
import json
import re
import sys

repo, config_image, raw_tags = sys.argv[1:]
try:
    tags = json.loads(raw_tags) or []
except Exception:
    raise SystemExit("Could not parse running image tags")
pattern = re.compile(r"^[0-9a-f]{40}$")
candidates = set()
prefix = repo + ":"
if config_image.startswith(prefix):
    configured_sha = config_image[len(prefix):]
    if pattern.fullmatch(configured_sha):
        candidates.add(configured_sha)
if not candidates:
    for tag in tags:
        if isinstance(tag, str) and tag.startswith(prefix):
            candidate = tag[len(prefix):]
            if pattern.fullmatch(candidate):
                candidates.add(candidate)
if len(candidates) != 1:
    raise SystemExit("Running image does not resolve to exactly one immutable release SHA")
print(next(iter(candidates)))
PY
)" || fail "Could not resolve the running container to one immutable release SHA."
resolved_app_id="$(docker_bounded image inspect "$IMAGE:$running_sha" --format '{{.Id}}')" || fail "Running image release tag is unavailable."
[ "$resolved_app_id" = "$app_image_id" ] || fail "Running image SHA tag does not resolve to its immutable image ID."
[ "$running_sha" = "$EXPECTED_SHA" ] || fail "Production SHA $running_sha does not match expected main SHA $EXPECTED_SHA."
echo "production_sha=$running_sha running_image_id=$app_image_id"

internal_body="$(timeout --signal=TERM --kill-after=2s 10s docker exec re-raise node -e 'fetch("http://127.0.0.1:3000/api/health", { signal: AbortSignal.timeout(8000) }).then(async (response) => { const body = (await response.text()).trim(); if (response.status !== 200 || body !== "{\"ok\":true}") process.exit(1); process.stdout.write("ok"); }).catch(() => process.exit(1));')" || fail "Internal application health request failed."
[ "$internal_body" = ok ] || fail "Internal application health response was unexpected."
public_body="$(timeout --signal=TERM --kill-after=2s 12s curl --fail --silent --show-error --connect-timeout 4 --max-time 10 https://re-raise.ru/api/health)" || fail "Public HTTPS health request failed."
[ "$public_body" = '{"ok":true}' ] || fail "Public HTTPS health response was unexpected."
echo "health=internal:200 public:https:200"

actual_chain="$(psql_read_only <<'SQL'
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '5000ms';
SELECT created_at::bigint::text || '|' || hash
FROM drizzle.__drizzle_migrations
ORDER BY created_at, id;
ROLLBACK;
SQL
)" || fail "Read-only migration-chain query failed."
if [ -n "$actual_chain" ]; then
  actual_count="$(printf '%s\n' "$actual_chain" | awk 'END { print NR }')"
else
  actual_count=0
fi
[ "$actual_count" = "$EXPECTED_MIGRATION_COUNT" ] || fail "Migration count mismatch (applied=$actual_count expected=$EXPECTED_MIGRATION_COUNT)."
[ "$actual_chain" = "$EXPECTED_CHAIN" ] || fail "Applied migration prefix or published hashes do not match main."
echo "migration_chain=$actual_count/$EXPECTED_MIGRATION_COUNT pending=0 hashes=verified"

active_tournaments="$(psql_read_only <<'SQL'
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '5000ms';
SELECT count(*)::int
FROM public.tournaments AS t
WHERE t.status IN ('open', 'closed')
  AND (
    t.start_at <= statement_timestamp()
    OR EXISTS (
      SELECT 1 FROM public.tournament_attendance AS a
      WHERE a.tournament_id = t.id
        AND (a.arrived OR a.arrived_at IS NOT NULL)
    )
    OR EXISTS (
      SELECT 1 FROM public.tournament_live_entries AS e
      WHERE e.tournament_id = t.id AND e.arrived
    )
    OR EXISTS (
      SELECT 1 FROM public.tournament_player_eliminations AS e
      WHERE e.tournament_id = t.id AND e.eliminated
    )
    OR EXISTS (
      SELECT 1 FROM public.tournament_pko_events AS p
      WHERE p.tournament_id = t.id
    )
  );
ROLLBACK;
SQL
)" || fail "Read-only active-tournament query failed."
[[ "$active_tournaments" =~ ^[0-9]+$ ]] || fail "Active-tournament query returned a non-numeric result."
[ "$active_tournaments" = 0 ] || fail "Release blocked: $active_tournaments started or operational unfinished tournament(s) found."
echo "started_unfinished_tournaments=0"

if [ ! -d "$BACKUP_ROOT" ]; then
  fail "Canonical PostgreSQL backup directory is missing."
fi
backup_file="$(find "$BACKUP_ROOT" -maxdepth 1 -type f -name 'reraise-*.dump' -printf '%T@ %p\n' | sort -nr | head -n 1 | cut -d' ' -f2-)"
[ -n "$backup_file" ] || fail "No completed PostgreSQL backup archive was found."
backup_mtime="$(stat -c '%Y' "$backup_file")" || fail "Could not stat the newest PostgreSQL backup."
now_epoch="$(date +%s)"
backup_age_seconds=$((now_epoch - backup_mtime))
[ "$backup_age_seconds" -ge 0 ] || fail "Newest PostgreSQL backup timestamp is in the future."
[ "$backup_age_seconds" -le "$MAX_BACKUP_AGE_SECONDS" ] || fail "Newest PostgreSQL backup is older than 24 hours."
backup_list="$(timeout --signal=TERM --kill-after=3s 20s docker exec -i "$DB_CONTAINER" pg_restore --list < "$backup_file")" || fail "pg_restore could not read the newest PostgreSQL backup."
grep -Eq 'TABLE DATA +public +players([[:space:]]|$)' <<<"$backup_list" || fail "Newest backup archive does not contain expected player data metadata."
backup_size="$(stat -c '%s' "$backup_file")" || fail "Could not read PostgreSQL backup size."
echo "postgres_backup=readable age_seconds=$backup_age_seconds size_bytes=$backup_size"

pair_id="$(python3 "$PAIR_TOOL" get-current "$APP_DIR")" || fail "Could not read the durable rollback pair pointer."
[ -n "$pair_id" ] || fail "Durable rollback pair pointer is missing."
pair_manifest="$(python3 "$PAIR_TOOL" validate "$APP_DIR" "$pair_id")" || fail "Durable rollback pair manifest or Compose checksum is invalid."
pair_image_id="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["image_id"])' <<<"$pair_manifest")" || fail "Rollback image ID is missing from the manifest."
pair_source_sha="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["source_release_sha"])' <<<"$pair_manifest")" || fail "Rollback source SHA is missing from the manifest."
pair_compose_sha="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["compose_sha256"])' <<<"$pair_manifest")" || fail "Rollback Compose checksum is missing from the manifest."
pair_compose="$APP_DIR/rollback-pairs/$pair_id/docker-compose.yml"
docker_bounded image inspect "$pair_image_id" --format '{{.Id}}' >/dev/null || fail "Immutable rollback image is unavailable."
pair_tag_id="$(docker_bounded image inspect "$IMAGE:$pair_source_sha" --format '{{.Id}}')" || fail "Rollback image has no verifiable immutable release tag."
[ "$pair_tag_id" = "$pair_image_id" ] || fail "Rollback source SHA does not resolve to its immutable image ID."
marker_image_id="$(docker_bounded image inspect "$IMAGE:rollback-previous" --format '{{.Id}}')" || fail "Rollback marker image is missing."
[ "$marker_image_id" = "$pair_image_id" ] || fail "Rollback marker tag and durable pair point to different image IDs."
[ -f "$pair_compose" ] || fail "Rollback Compose file is missing."
compose_sha="$(sha256sum "$pair_compose" | awk '{print $1}')" || fail "Could not checksum rollback Compose."
[ "$compose_sha" = "$pair_compose_sha" ] || fail "Rollback Compose checksum does not match the manifest."
compose_bounded "$pair_image_id" "$pair_compose" config --quiet || fail "Rollback Compose is not valid."
compose_bounded "$pair_image_id" "$pair_compose" config --environment \
  | python3 "$PAIR_TOOL" check-environment "$APP_DIR" "$pair_id" >/dev/null \
  || fail "Required rollback runtime variable names are unavailable."
echo "rollback_pair=valid id=$pair_id source_sha=$pair_source_sha image_id=$pair_image_id compose_sha256=$pair_compose_sha"

advent_state="$(psql_read_only <<'SQL'
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '5000ms';
SELECT
  COALESCE(s.value->>'enabled', 'missing') || '|' ||
  COALESCE((
    SELECT count(*)::text
    FROM jsonb_array_elements(COALESCE(s.value->'days', '[]'::jsonb)) AS days(day_json)
    WHERE COALESCE((days.day_json->>'published')::boolean, false)
  ), '0') || '|' ||
  (SELECT count(*)::text FROM public.advent_2026_claims)
FROM (VALUES (1)) AS seed(n)
LEFT JOIN public.app_settings AS s ON s.key = 'reraise_advent_2026';
ROLLBACK;
SQL
)" || fail "Read-only Advent preservation aggregate failed."
[[ "$advent_state" =~ ^(true|false|missing)\|[0-9]+\|[0-9]+$ ]] || fail "Advent preservation aggregate returned an unexpected shape."
echo "advent_state=enabled,published_days,claims:$advent_state"

echo "PRODUCTION RELEASE GATES PASS"
