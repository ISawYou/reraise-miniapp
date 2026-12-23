#!/usr/bin/env bash
# Runs on the VPS from the deploy workflow. Only the app service is recreated.
set -Eeuo pipefail

EXPECTED_SHA="${1:?expected commit SHA required}"
IMAGE="${2:?image repository required}"
CANDIDATE_ID="${3:?deployment attempt id required}"
EXPECTED_CHECKSUM="${4:?candidate checksum required}"
PAIR_TOOL_PATH="${5:?rollback helper path required}"
PAIR_TOOL_CHECKSUM="${6:?rollback helper checksum required}"
[[ "$EXPECTED_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid commit SHA' >&2; exit 1; }
[[ "$IMAGE" == ghcr.io/isawyou/re-raise ]] || { echo 'Unexpected image repository' >&2; exit 1; }
[[ "$CANDIDATE_ID" =~ ^[0-9]+\.[0-9]+$ ]] || { echo 'Invalid deployment attempt id' >&2; exit 1; }
[[ "$EXPECTED_CHECKSUM" =~ ^[0-9a-f]{64}$ ]] || { echo 'Invalid candidate checksum' >&2; exit 1; }
[[ "$PAIR_TOOL_CHECKSUM" =~ ^[0-9a-f]{64}$ ]] || { echo 'Invalid rollback helper checksum' >&2; exit 1; }

DEPLOY_ROOT="${DEPLOY_ROOT:-/opt/reraise}"
CANONICAL_COMPOSE="$DEPLOY_ROOT/docker-compose.yml"
DEPLOY_COMPOSE="$DEPLOY_ROOT/docker-compose.deploy.$CANDIDATE_ID.yml"
BACKUP_COMPOSE="$DEPLOY_ROOT/docker-compose.rollback.yml"
RECOVERY_STATE_FILE="$DEPLOY_ROOT/.deploy-recovery-state"
PAIR_TOOL="$PAIR_TOOL_PATH"
RECOVERY_TAG="$IMAGE:deploy-recovery"
LOCK_PATH="${DEPLOY_LOCK_PATH:-/var/lock/poker-production.lock}"
PUBLIC_URL="${DEPLOY_PUBLIC_URL:-https://re-raise.ru}"
NEW_IMAGE_REF="$IMAGE:$EXPECTED_SHA"
NEEDS_ROLLBACK=0
PREPARED=0

# The job has 30 minutes. Even a failed forward attempt leaves time for one
# bounded recovery attempt; a nonresponsive Docker daemon cannot be guaranteed.
LOCK_WAIT_SECONDS="${DEPLOY_LOCK_WAIT_SECONDS:-180}"
PULL_SECONDS="${DEPLOY_PULL_SECONDS:-180}"
COMPOSE_SECONDS="${DEPLOY_COMPOSE_SECONDS:-90}"
HEALTH_SECONDS="${DEPLOY_HEALTH_SECONDS:-150}"
DOCKER_SECONDS="${DEPLOY_DOCKER_SECONDS:-12}"

docker_bounded() { timeout --signal=TERM --kill-after=5s "$DOCKER_SECONDS" docker "$@"; }
compose_bounded() {
  local seconds="$1" compose_file="$2" image_ref="$3"
  shift 3
  timeout --signal=TERM --kill-after=5s "$seconds" env RERAISE_IMAGE="$image_ref" \
    docker compose --project-directory "$DEPLOY_ROOT" -f "$compose_file" "$@"
}
public_health() {
  local body
  body="$(curl --fail --silent --show-error --connect-timeout 4 --max-time 10 "$PUBLIC_URL/api/health")" || return 1
  [ "$body" = '{"ok":true}' ]
}
verify_candidate() {
  local actual
  actual="$(sha256sum "$DEPLOY_COMPOSE" | awk '{print $1}')" || return 1
  [ "$actual" = "$EXPECTED_CHECKSUM" ] || {
    echo "Candidate Compose checksum mismatch for $DEPLOY_COMPOSE" >&2
    return 1
  }
}
restore_canonical() {
  # Keep the backup until after the marker is removed. If interrupted after
  # this atomic replacement, the next run still has both recovery inputs.
  cp -p "$BACKUP_COMPOSE" "$CANONICAL_COMPOSE.restore.$CANDIDATE_ID"
  mv -f "$CANONICAL_COMPOSE.restore.$CANDIDATE_ID" "$CANONICAL_COMPOSE"
}
sync_rollback_tag() {
  local pair_id="$1" pair_image
  if [ -n "$pair_id" ]; then
    pair_image="$(python3 "$PAIR_TOOL" get-image "$DEPLOY_ROOT" "$pair_id")"
    docker_bounded image inspect "$pair_image" --format '{{.Id}}' >/dev/null || return 1
    docker_bounded tag "$pair_image" "$IMAGE:rollback-previous"
  else
    docker_bounded image rm "$IMAGE:rollback-previous" >/dev/null || true
  fi
}
resolve_source_sha() {
  local image_id="$1" config_image="$2" sha resolved tags
  if [ -n "$PREVIOUS_PAIR_ID" ]; then
    local pair_image
    pair_image="$(python3 "$PAIR_TOOL" get-image "$DEPLOY_ROOT" "$PREVIOUS_PAIR_ID")"
    if [ "$pair_image" = "$image_id" ]; then
      sha="$(python3 "$PAIR_TOOL" get-source-sha "$DEPLOY_ROOT" "$PREVIOUS_PAIR_ID")"
      [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || return 1
      printf '%s\n' "$sha"
      return 0
    fi
  fi
  if [[ "$config_image" == "$IMAGE:"* ]]; then
    sha="${config_image#"$IMAGE:"}"
    if [[ "$sha" =~ ^[0-9a-f]{40}$ ]]; then
      resolved="$(docker_bounded image inspect "$IMAGE:$sha" --format '{{.Id}}')" || return 1
      if [ "$resolved" = "$image_id" ]; then
        printf '%s\n' "$sha"
        return 0
      fi
    fi
  fi
  # Compose recreations from an image ID set Config.Image to that ID on
  # Docker. Recover the release SHA from a locally retained immutable GHCR
  # SHA tag, requiring exactly one unique tag that resolves to this image ID.
  tags="$(docker_bounded images --no-trunc --format '{{.ID}} {{.Tag}}' "$IMAGE")" || return 1
  sha="$(python3 -c 'import re,sys; image=sys.argv[1]; found=sorted({tag for row in sys.stdin.read().splitlines() if len((parts:=row.split())) == 2 for image_id,tag in [parts] if image_id == image and re.fullmatch(r"[0-9a-f]{40}", tag)}); print(found[0] if len(found)==1 else "")' "$image_id" <<<"$tags")"
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo 'Cannot uniquely resolve source release SHA for running image ID' >&2; return 1; }
  resolved="$(docker_bounded image inspect "$IMAGE:$sha" --format '{{.Id}}')" || return 1
  [ "$resolved" = "$image_id" ] || { echo 'Source release SHA does not resolve to running image ID' >&2; return 1; }
  printf '%s\n' "$sha"
}
finish_recovery() {
  local rotate_old_pair="${1:-no}"
  python3 "$PAIR_TOOL" recovery-clear "$DEPLOY_ROOT"
  rm -f "$BACKUP_COMPOSE"
  docker_bounded image rm "$RECOVERY_TAG" >/dev/null || echo 'Recovery tag retained for safety.' >&2
  if [ "$rotate_old_pair" = yes ] && [ -n "$PREVIOUS_PAIR_ID" ]; then
    rm -rf -- "$DEPLOY_ROOT/rollback-pairs/$PREVIOUS_PAIR_ID"
  fi
}
verify_image_and_health() {
  local expected_image="$1" deadline=$((SECONDS + HEALTH_SECONDS)) state status health actual
  while true; do
    state="$(docker_bounded inspect re-raise --format '{{json .State}}')" || return 1
    status="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["Status"])' <<<"$state")"
    health="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("Health",{}).get("Status","missing"))' <<<"$state")"
    if [ "$status" = running ] && [ "$health" = healthy ]; then
      actual="$(docker_bounded inspect re-raise --format '{{.Image}}')" || return 1
      [ "$actual" = "$expected_image" ] || { echo "Wrong running image: $actual (expected $expected_image)" >&2; return 1; }
      public_health || { echo 'Public health failed' >&2; return 1; }
      echo "Verified running image $actual and public health."
      return 0
    fi
    case "$status:$health" in
      exited:*|dead:*|*:unhealthy) echo "Container failed: $status/$health" >&2; return 1 ;;
    esac
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "Health verification timed out: $status/$health" >&2
      return 1
    fi
    sleep 5
  done
}
restore_previous() {
  local previous_image="$1" compose_file="$2"
  echo "Attempting bounded recovery to $previous_image using $compose_file" >&2
  [ -f "$compose_file" ] || { echo 'Recovery Compose missing' >&2; return 1; }
  docker_bounded image inspect "$previous_image" --format '{{.Id}}' >/dev/null || return 1
  compose_bounded "$COMPOSE_SECONDS" "$compose_file" "$previous_image" up -d --no-deps app || return 1
  verify_image_and_health "$previous_image" || return 1
  echo 'Recovery verified: prior image running and public health OK.' >&2
}
PREVIOUS_PAIR_ID=""
NEW_PAIR_ID=""
on_exit() {
  local code=$?
  trap - EXIT
  if [ "$code" -ne 0 ] && [ "$NEEDS_ROLLBACK" -eq 1 ]; then
    if restore_previous "$PREVIOUS_IMAGE_ID" "$BACKUP_COMPOSE"; then
      restore_canonical
      python3 "$PAIR_TOOL" set-current "$DEPLOY_ROOT" "$PREVIOUS_PAIR_ID"
      sync_rollback_tag "$PREVIOUS_PAIR_ID"
      finish_recovery
      if [ -n "$NEW_PAIR_ID" ]; then rm -rf -- "$DEPLOY_ROOT/rollback-pairs/$NEW_PAIR_ID"; fi
      rm -f "$DEPLOY_COMPOSE"
      echo 'Canonical Compose restored; deploy remains failed.' >&2
    else
      echo 'RECOVERY FAILED: Docker runtime may be unavailable. Canonical backup and recovery marker retained; manual intervention required.' >&2
    fi
  elif [ "$code" -ne 0 ] && [ "$PREPARED" -eq 1 ]; then
    # Pull failed before the app was touched. The old container and canonical
    # file are still live; no Compose operation is necessary.
    finish_recovery
  fi
  exit "$code"
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

cd "$DEPLOY_ROOT"
[ -f "$CANONICAL_COMPOSE" ] || { echo 'Canonical Compose missing' >&2; exit 1; }
exec 9>"$LOCK_PATH"
flock -w "$LOCK_WAIT_SECONDS" 9 || { echo 'Shared production lock unavailable' >&2; exit 1; }
echo 'Shared production lock acquired.'
[[ "$PAIR_TOOL" == "$DEPLOY_ROOT/rollback-pair.$CANDIDATE_ID.py" ]] || { echo 'Unexpected rollback helper path' >&2; exit 1; }
PAIR_TOOL_ACTUAL="$(sha256sum "$PAIR_TOOL" | awk '{print $1}')"
[ "$PAIR_TOOL_ACTUAL" = "$PAIR_TOOL_CHECKSUM" ] || { echo 'Rollback helper checksum mismatch' >&2; exit 1; }
cp -p "$PAIR_TOOL" "$DEPLOY_ROOT/rollback-pair.py.tmp.$CANDIDATE_ID"
mv -f "$DEPLOY_ROOT/rollback-pair.py.tmp.$CANDIDATE_ID" "$DEPLOY_ROOT/rollback-pair.py"

# A cancelled prior run may have left an app container in Created. Restore its
# captured healthy image before attempting another deployment.
if [ -f "$RECOVERY_STATE_FILE" ]; then
  RECOVERY_STATE="$(python3 "$PAIR_TOOL" recovery-read "$DEPLOY_ROOT")" || { echo 'Invalid recovery state; refusing new deploy.' >&2; exit 1; }
  PREVIOUS_IMAGE_ID="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["image_id"])' <<<"$RECOVERY_STATE")"
  PREVIOUS_PAIR_ID="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["previous_pair_id"])' <<<"$RECOVERY_STATE")"
  [ -f "$BACKUP_COMPOSE" ] || { echo 'Recovery Compose missing; refusing new deploy.' >&2; exit 1; }
  docker_bounded image inspect "$PREVIOUS_IMAGE_ID" --format '{{.Id}}' >/dev/null || { echo 'Recovery image missing; refusing new deploy.' >&2; exit 1; }
  restore_previous "$PREVIOUS_IMAGE_ID" "$BACKUP_COMPOSE" || {
    echo 'Prior interrupted deployment could not be recovered; refusing new deploy.' >&2
    exit 1
  }
  restore_canonical
  python3 "$PAIR_TOOL" set-current "$DEPLOY_ROOT" "$PREVIOUS_PAIR_ID"
  sync_rollback_tag "$PREVIOUS_PAIR_ID"
  finish_recovery
fi

# A durable rollback pair is independent of the interrupted-deploy marker.
# Validate it before any Docker mutation; an invalid published pair blocks deploy.
PREVIOUS_PAIR_ID="$(python3 "$PAIR_TOOL" get-current "$DEPLOY_ROOT")" || { echo 'Durable rollback pair is invalid; refusing deploy.' >&2; exit 1; }
if [ -n "$PREVIOUS_PAIR_ID" ]; then
  PREVIOUS_PAIR_IMAGE="$(python3 "$PAIR_TOOL" get-image "$DEPLOY_ROOT" "$PREVIOUS_PAIR_ID")"
  docker_bounded image inspect "$PREVIOUS_PAIR_IMAGE" --format '{{.Id}}' >/dev/null || { echo 'Durable rollback image is missing; refusing deploy.' >&2; exit 1; }
  PREVIOUS_PAIR_COMPOSE="$DEPLOY_ROOT/rollback-pairs/$PREVIOUS_PAIR_ID/docker-compose.yml"
  compose_bounded "$DOCKER_SECONDS" "$PREVIOUS_PAIR_COMPOSE" "$PREVIOUS_PAIR_IMAGE" config --environment \
    | python3 "$PAIR_TOOL" check-environment "$DEPLOY_ROOT" "$PREVIOUS_PAIR_ID" || { echo 'Durable rollback runtime variables unavailable; refusing deploy.' >&2; exit 1; }
  ROLLBACK_TAG_IMAGE="$(docker_bounded image inspect "$IMAGE:rollback-previous" --format '{{.Id}}')" || { echo 'Durable rollback tag is missing; refusing deploy.' >&2; exit 1; }
  [ "$ROLLBACK_TAG_IMAGE" = "$PREVIOUS_PAIR_IMAGE" ] || { echo 'Durable rollback image/tag mismatch; refusing deploy.' >&2; exit 1; }
fi

# Keep the ordinary automatic deploy fail-closed during a started or
# operationally unfinished tournament. Preliminary attendance on a future
# event is not evidence that play started; live entries, eliminations, and
# PKO events remain blockers regardless of scheduled start time.
active_tournaments="$(timeout --signal=TERM --kill-after=3s 12s docker exec -i poker-clock-db \
  psql -X -q -A -t -v ON_ERROR_STOP=1 -U reraise -d reraise <<'SQL'
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '5000ms';
-- TOURNAMENT_RELEASE_GATE_QUERY_BEGIN
SELECT count(*)::int
FROM public.tournaments AS t
WHERE t.status IN ('open', 'closed')
  AND (
    t.start_at <= statement_timestamp()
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
-- TOURNAMENT_RELEASE_GATE_QUERY_END
ROLLBACK;
SQL
)" || { echo 'Could not verify started or unfinished tournaments; refusing deploy.' >&2; exit 1; }
[[ "$active_tournaments" =~ ^[0-9]+$ ]] || { echo 'Tournament gate returned a non-numeric result; refusing deploy.' >&2; exit 1; }
[ "$active_tournaments" = 0 ] || { echo "Active-tournament gate blocked deploy ($active_tournaments started or operationally unfinished)." >&2; exit 1; }
echo 'Active-tournament gate passed.'

verify_candidate || exit 1
compose_bounded "$DOCKER_SECONDS" "$CANONICAL_COMPOSE" "$IMAGE:latest" config --quiet
compose_bounded "$DOCKER_SECONDS" "$DEPLOY_COMPOSE" "$NEW_IMAGE_REF" config --quiet
state="$(docker_bounded inspect re-raise --format '{{json .State}}')" || exit 1
status="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["Status"])' <<<"$state")"
health="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("Health",{}).get("Status","missing"))' <<<"$state")"
if [ "$status:$health" != running:healthy ] || ! public_health; then
  echo "Current app is not confirmed healthy ($status/$health); refusing to replace it." >&2
  exit 1
fi
PREVIOUS_IMAGE_ID="$(docker_bounded inspect re-raise --format '{{.Image}}')"
[[ "$PREVIOUS_IMAGE_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
docker_bounded image inspect "$PREVIOUS_IMAGE_ID" --format '{{.Id}}' >/dev/null
PREVIOUS_SOURCE_REF="$(docker_bounded inspect re-raise --format '{{.Config.Image}}')"
PREVIOUS_SOURCE_SHA="$(resolve_source_sha "$PREVIOUS_IMAGE_ID" "$PREVIOUS_SOURCE_REF")" || { echo 'Cannot identify previous image source release SHA; refusing deploy.' >&2; exit 1; }
cp -p "$CANONICAL_COMPOSE" "$BACKUP_COMPOSE.tmp.$CANDIDATE_ID"
mv -f "$BACKUP_COMPOSE.tmp.$CANDIDATE_ID" "$BACKUP_COMPOSE"
python3 "$PAIR_TOOL" recovery-write "$DEPLOY_ROOT" "$PREVIOUS_IMAGE_ID" "$PREVIOUS_PAIR_ID"
PREPARED=1
docker_bounded tag "$PREVIOUS_IMAGE_ID" "$RECOVERY_TAG"

timeout --signal=TERM --kill-after=5s "$PULL_SECONDS" docker pull "$NEW_IMAGE_REF"
NEW_IMAGE_ID="$(docker_bounded image inspect "$NEW_IMAGE_REF" --format '{{.Id}}')"
echo "Pulled $NEW_IMAGE_REF as $NEW_IMAGE_ID"

verify_candidate
NEEDS_ROLLBACK=1
compose_bounded "$COMPOSE_SECONDS" "$DEPLOY_COMPOSE" "$NEW_IMAGE_REF" up -d --no-deps app
verify_image_and_health "$NEW_IMAGE_ID"
curl --fail --silent --show-error --connect-timeout 4 --max-time 10 "$PUBLIC_URL/api/settings" >/dev/null
curl --fail --silent --show-error --connect-timeout 4 --max-time 10 "$PUBLIC_URL/" >/dev/null
leaderboard_status="$(curl --silent --show-error --connect-timeout 4 --max-time 10 -o /dev/null -w '%{http_code}' "$PUBLIC_URL/api/leaderboard")"
case "$leaderboard_status" in 200|404) ;; *) echo "Leaderboard status $leaderboard_status" >&2; exit 1 ;; esac

mv -f "$DEPLOY_COMPOSE" "$CANONICAL_COMPOSE"
NEW_PAIR_ID="$PREVIOUS_SOURCE_SHA.$CANDIDATE_ID"
python3 "$PAIR_TOOL" create "$DEPLOY_ROOT" "$NEW_PAIR_ID" "$PREVIOUS_IMAGE_ID" "$PREVIOUS_SOURCE_SHA" "$BACKUP_COMPOSE"
python3 "$PAIR_TOOL" validate "$DEPLOY_ROOT" "$NEW_PAIR_ID" >/dev/null
docker_bounded image inspect "$PREVIOUS_IMAGE_ID" --format '{{.Id}}' >/dev/null
docker_bounded tag "$PREVIOUS_IMAGE_ID" "$IMAGE:rollback-previous"
python3 "$PAIR_TOOL" set-current "$DEPLOY_ROOT" "$NEW_PAIR_ID"
NEEDS_ROLLBACK=0
finish_recovery yes
echo "Deploy complete: $EXPECTED_SHA ($NEW_IMAGE_ID), public health verified; durable rollback pair $NEW_PAIR_ID recorded."
