#!/usr/bin/env python3
"""Fail-closed eligibility policy for an explicitly approved app-only hotfix.

This validates evidence only. It never connects to production or deploys. A
caller must obtain each evidence field from trusted GitHub/VPS checks; unknown
or caller-asserted request-drain state is not sufficient for a live release.
"""
import json
import re
import sys

PROTECTED_PATHS = (
    "drizzle/",
    "migrations/",
    "lib/db/",
    "docker-compose.yml",
    "scripts/deploy-production.sh",
    "scripts/rollback-production.sh",
    "app/api/integrations/",
    "app/api/admin/floor-control/",
    "features/pko",
    "lib/pko",
    "features/floor-control",
    "lib/floor-control",
    "features/tournament",
    "lib/repositories/tournament",
    "app/api/tournaments/",
    "app/api/admin/tournaments/",
    "app/api/admin/registrations/",
    "app/api/admin/pko/",
)
APP_CHANGE_ROOTS = ("app/", "components/", "features/", "lib/", "public/")
# There is currently no implemented, trusted Nginx drain/status integration.
# This remains empty until a server-side mechanism is added and tested.
TRUSTED_REQUEST_DRAIN_SOURCES: frozenset[str] = frozenset()


def evaluate(evidence: dict) -> list[str]:
    blocked: list[str] = []
    target = evidence.get("target", {})
    approval = evidence.get("approval", {})
    if approval.get("actor", "").casefold() != "isawyou":
        blocked.append("approval must be initiated by repository owner ISawYou")
    if approval.get("pr") != target.get("pr") or approval.get("sha") != target.get("sha"):
        blocked.append("owner approval must name the exact target PR and SHA")
    if type(target.get("pr")) is not int or target.get("pr", 0) <= 0:
        blocked.append("target PR number is missing")
    if not isinstance(target.get("sha"), str) or not re.fullmatch(r"[0-9a-fA-F]{40}", target.get("sha", "")):
        blocked.append("target SHA is missing or malformed")
    if evidence.get("exact_head_ci") is not True:
        blocked.append("exact-head CI is not confirmed")

    paths = evidence.get("changed_paths")
    if not isinstance(paths, list) or not paths:
        blocked.append("changed-file list is missing")
    else:
        for path in paths:
            if not isinstance(path, str) or path.startswith("/") or ".." in path.split("/"):
                blocked.append("changed-file list contains an invalid path")
                break
            if any(path == protected.rstrip("/") or path.startswith(protected) for protected in PROTECTED_PATHS):
                blocked.append(f"protected production scope changed: {path}")
                break
            if not path.startswith(APP_CHANGE_ROOTS):
                blocked.append(f"change is outside the app-only hotfix scope: {path}")
                break

    for key, label in (
        ("shared_lock_available", "shared production lock is unavailable"),
        ("app_db_clock_healthy", "app, PostgreSQL, or Clock health is not confirmed"),
        ("backup_readable", "fresh readable backup is not confirmed"),
        ("rollback_pair_valid", "compatible rollback pair is not confirmed"),
        ("migration_chain_unchanged", "migration chain is not confirmed unchanged"),
        ("app_only_recreate", "deployment is not limited to app without dependencies"),
        ("sessions_persist", "session continuity is not confirmed"),
    ):
        if evidence.get(key) is not True:
            blocked.append(label)

    requests = evidence.get("active_requests")
    if requests != 0:
        blocked.append("active requests are nonzero or unknown")
    if evidence.get("request_admission_drained") is not True:
        blocked.append("new requests cannot be stopped while existing requests drain")
    if evidence.get("request_drain_source") not in TRUSTED_REQUEST_DRAIN_SOURCES:
        blocked.append("no trusted request-drain source is configured")
    return blocked


def main() -> int:
    try:
        evidence = json.load(sys.stdin)
    except Exception:
        print("BLOCKED: evidence JSON is missing or invalid")
        return 2
    blocked = evaluate(evidence)
    if blocked:
        print("BLOCKED")
        for reason in blocked:
            print(f"- {reason}")
        return 1
    print("ELIGIBLE: evidence satisfies the hotfix policy; a separate exact-PR/SHA deployment authorization is still required")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
