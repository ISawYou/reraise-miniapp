#!/usr/bin/env bash
# Explicit, bounded, app-only rollback to the currently published durable pair.
set -Eeuo pipefail
DEPLOY_ROOT="${DEPLOY_ROOT:-/opt/reraise}"
IMAGE="ghcr.io/isawyou/re-raise"
LOCK_PATH="${DEPLOY_LOCK_PATH:-/var/lock/poker-production.lock}"
PUBLIC_URL="${DEPLOY_PUBLIC_URL:-https://re-raise.ru}"
COMPOSE_SECONDS="${DEPLOY_COMPOSE_SECONDS:-90}"
DOCKER_SECONDS="${DEPLOY_DOCKER_SECONDS:-12}"
HEALTH_SECONDS="${DEPLOY_HEALTH_SECONDS:-150}"
PAIR_TOOL="$DEPLOY_ROOT/rollback-pair.py"
RECOVERY_STATE="$DEPLOY_ROOT/.deploy-recovery-state"
BACKUP="$DEPLOY_ROOT/docker-compose.rollback.yml"
RECOVERY_TAG="$IMAGE:deploy-recovery"
PREVIOUS_IMAGE=""
PAIR_ID=""
PREPARED=0

docker_bounded() { timeout --signal=TERM --kill-after=5s "$DOCKER_SECONDS" docker "$@"; }
compose_bounded() {
  local seconds="$1" file="$2" image="$3"
  shift 3
  timeout --signal=TERM --kill-after=5s "$seconds" env RERAISE_IMAGE="$image" \
    docker compose --project-directory "$DEPLOY_ROOT" -f "$file" "$@"
}
health_ok() {
  local state status health actual deadline=$((SECONDS + HEALTH_SECONDS))
  while [ "$SECONDS" -lt "$deadline" ]; do
    state="$(docker_bounded inspect re-raise --format '{{json .State}}')" || return 1
    status="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["Status"])' <<<"$state")"
    health="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("Health",{}).get("Status","missing"))' <<<"$state")"
    if [ "$status" = running ] && [ "$health" = healthy ]; then
      actual="$(docker_bounded inspect re-raise --format '{{.Image}}')" || return 1
      [ "$actual" = "$TARGET_IMAGE" ] || return 1
      curl --fail --silent --show-error --connect-timeout 4 --max-time 10 "$PUBLIC_URL/api/health" | grep -Fxq '{"ok":true}' || return 1
      return 0
    fi
    case "$status:$health" in exited:*|dead:*|*:unhealthy) return 1 ;; esac
    sleep 5
  done
  return 1
}
restore_original() {
  compose_bounded "$COMPOSE_SECONDS" "$BACKUP" "$PREVIOUS_IMAGE" up -d --no-deps app || return 1
  TARGET_IMAGE="$PREVIOUS_IMAGE" health_ok || return 1
  cp -p "$BACKUP" "$DEPLOY_ROOT/docker-compose.yml.restore.rollback"
  mv -f "$DEPLOY_ROOT/docker-compose.yml.restore.rollback" "$DEPLOY_ROOT/docker-compose.yml"
  python3 "$PAIR_TOOL" set-current "$DEPLOY_ROOT" "$PAIR_ID"
  local pair_image
  pair_image="$(python3 "$PAIR_TOOL" get-image "$DEPLOY_ROOT" "$PAIR_ID")"
  docker_bounded tag "$pair_image" "$IMAGE:rollback-previous"
  python3 "$PAIR_TOOL" recovery-clear "$DEPLOY_ROOT"
  rm -f "$BACKUP"
  docker_bounded image rm "$RECOVERY_TAG" >/dev/null || true
}
on_exit() {
  local code=$?
  trap - EXIT
  if [ "$code" -ne 0 ] && [ "$PREPARED" -eq 1 ]; then
    if restore_original; then
      echo 'Rollback attempt failed; original runtime restored and verified.' >&2
    else
      echo 'Rollback recovery incomplete; durable recovery state and backup retained. Docker runtime failure cannot be guaranteed recoverable.' >&2
    fi
  fi
  exit "$code"
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

exec 9>"$LOCK_PATH"
flock -w "${DEPLOY_LOCK_WAIT_SECONDS:-180}" 9 || { echo 'Shared production lock unavailable' >&2; exit 1; }
[ ! -e "$RECOVERY_STATE" ] || { echo 'Interrupted deployment recovery is pending; refusing manual rollback.' >&2; exit 1; }
PAIR_ID="$(python3 "$PAIR_TOOL" get-current "$DEPLOY_ROOT")"
[ -n "$PAIR_ID" ] || { echo 'Durable rollback pair missing; refusing manual rollback.' >&2; exit 1; }
PAIR_MANIFEST="$(python3 "$PAIR_TOOL" validate "$DEPLOY_ROOT" "$PAIR_ID")"
TARGET_IMAGE="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["image_id"])' <<<"$PAIR_MANIFEST")"
PAIR_COMPOSE="$DEPLOY_ROOT/rollback-pairs/$PAIR_ID/docker-compose.yml"
docker_bounded image inspect "$TARGET_IMAGE" --format '{{.Id}}' >/dev/null || { echo 'Rollback image missing' >&2; exit 1; }
ROLLBACK_TAG_IMAGE="$(docker_bounded image inspect "$IMAGE:rollback-previous" --format '{{.Id}}')" || { echo 'Rollback marker tag missing' >&2; exit 1; }
[ "$ROLLBACK_TAG_IMAGE" = "$TARGET_IMAGE" ] || { echo 'Rollback marker tag does not match the durable pair' >&2; exit 1; }
compose_bounded "$DOCKER_SECONDS" "$PAIR_COMPOSE" "$TARGET_IMAGE" config --quiet
compose_bounded "$DOCKER_SECONDS" "$PAIR_COMPOSE" "$TARGET_IMAGE" config --environment \
  | python3 "$PAIR_TOOL" check-environment "$DEPLOY_ROOT" "$PAIR_ID" || { echo 'Rollback runtime variables unavailable; refusing rollback.' >&2; exit 1; }
PREVIOUS_IMAGE="$(docker_bounded inspect re-raise --format '{{.Image}}')"
[[ "$PREVIOUS_IMAGE" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo 'Cannot identify current image' >&2; exit 1; }
docker_bounded image inspect "$PREVIOUS_IMAGE" --format '{{.Id}}' >/dev/null
cp -p "$DEPLOY_ROOT/docker-compose.yml" "$BACKUP.tmp.manual"
mv -f "$BACKUP.tmp.manual" "$BACKUP"
python3 "$PAIR_TOOL" recovery-write "$DEPLOY_ROOT" "$PREVIOUS_IMAGE" "$PAIR_ID"
PREPARED=1
docker_bounded tag "$PREVIOUS_IMAGE" "$RECOVERY_TAG"
compose_bounded "$COMPOSE_SECONDS" "$PAIR_COMPOSE" "$TARGET_IMAGE" up -d --no-deps app
health_ok
cp -p "$PAIR_COMPOSE" "$DEPLOY_ROOT/docker-compose.yml.rollback"
mv -f "$DEPLOY_ROOT/docker-compose.yml.rollback" "$DEPLOY_ROOT/docker-compose.yml"
docker_bounded tag "$TARGET_IMAGE" "$IMAGE:rollback-previous"
python3 "$PAIR_TOOL" set-current "$DEPLOY_ROOT" "$PAIR_ID"
python3 "$PAIR_TOOL" recovery-clear "$DEPLOY_ROOT"
PREPARED=0
rm -f "$BACKUP"
docker_bounded image rm "$RECOVERY_TAG" >/dev/null || true
echo "Application rollback verified at pair $PAIR_ID ($TARGET_IMAGE); PostgreSQL was not changed."
