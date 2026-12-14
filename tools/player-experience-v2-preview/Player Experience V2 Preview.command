#!/bin/zsh
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PREVIEW_URL="http://127.0.0.1:4179"
PID_FILE="/tmp/reraise-player-experience-v2-preview.pid"
LOG_FILE="/tmp/reraise-player-experience-v2-preview.log"
if ! curl -fsS "$PREVIEW_URL" >/dev/null 2>&1; then
  (cd "$REPO_ROOT" && nohup node tools/player-experience-v2-preview/serve.mjs >"$LOG_FILE" 2>&1 & echo $! >"$PID_FILE")
  for _ in {1..30}; do
    if curl -fsS "$PREVIEW_URL" >/dev/null 2>&1; then break; fi
    sleep 0.2
  done
fi
open "$PREVIEW_URL"
echo "RERAISE Player Experience V2 preview opened at $PREVIEW_URL"
echo "To stop it later: kill \"\$(cat $PID_FILE)\""
