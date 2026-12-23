# Controlled production app hotfixes during a tournament

## Standard deploy remains blocked

The normal deployment path checks the tournament gate under the shared
`/var/lock/poker-production.lock` before pulling or recreating the app. A
started or operationally unfinished tournament blocks that path. Preliminary
attendance on a future tournament is not a blocker by itself. A scheduled
start that has passed, an arrived live entry, an elimination, or any PKO event
still blocks it.

## Hotfix eligibility

The `hotfix-release-policy.py` helper validates evidence for a separate,
app-only hotfix decision. The owner must explicitly approve the exact PR
number and 40-character head SHA, and exact-head CI must be successful. The
changed files must remain in the app-only scope; schema, migrations, Compose,
Poker Clock integration, PKO, Floor Control, and tournament-accounting paths
are rejected. Health, the shared lock, readable backup, compatible rollback
pair, unchanged migrations, app-only recreation, and persisted sessions must
all be confirmed.

An active tournament does not waive request safety. The checker requires both
zero active app requests and a verified way to stop new requests while the
old requests drain. A numeric zero without admission control is insufficient:
a request could arrive before the container is replaced. Unknown values fail
closed. The helper is an evidence validator only; it does not connect to
production and cannot create evidence by itself.

## Current infrastructure limitation

Production has one app container at `127.0.0.1:3002`; Compose recreates that
container with `up -d --no-deps app`. The repository does not configure a
trusted Nginx request-drain/status mechanism or a second app instance behind
an independently switchable upstream. Therefore the current production setup
cannot prove that new requests are stopped and in-flight requests have
finished. The hotfix policy must report `BLOCKED` for a live release until a
trusted drain mechanism exists and its evidence is wired into the controlled
workflow. Do not pass a manually asserted `drained` value or bypass the normal
deploy gate.

This limitation is separate from session storage: sessions live in PostgreSQL
and the app can be recreated without restarting PostgreSQL or Poker Clock.
That does not protect an HTTP request that is in flight during container
replacement.

