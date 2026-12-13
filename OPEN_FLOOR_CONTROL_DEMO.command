#!/bin/zsh
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "$0")" && pwd)"
export DATABASE_URL="postgres://floor_sandbox@127.0.0.1:55432/reraise_floor_dev"
export DATABASE_PROVIDER=postgres
cd "$ROOT"

if [[ ! -x "$ROOT/node_modules/.bin/next" ]]; then
  print -u2 "Не найдены локальные зависимости приложения. Откройте готовый sandbox checkout после установки зависимостей."
  read -k 1 "?Нажмите любую клавишу для закрытия..."
  exit 1
fi

npm run floor:shadow:integrated-sandbox
