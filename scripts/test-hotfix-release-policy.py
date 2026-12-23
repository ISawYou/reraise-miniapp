#!/usr/bin/env python3
"""Focused fail-closed tests for an explicitly authorized app hotfix."""
import copy
import importlib.util
import pathlib

PATH = pathlib.Path(__file__).with_name("hotfix-release-policy.py")
spec = importlib.util.spec_from_file_location("hotfix_policy", PATH)
module = importlib.util.module_from_spec(spec)
assert spec and spec.loader
spec.loader.exec_module(module)

BASE = {
    "target": {"pr": 106, "sha": "a" * 40},
    "approval": {"actor": "ISawYou", "pr": 106, "sha": "a" * 40},
    "exact_head_ci": True,
    "changed_paths": ["app/api/advent/route.ts", "components/advent/card.tsx"],
    "shared_lock_available": True,
    "app_db_clock_healthy": True,
    "backup_readable": True,
    "rollback_pair_valid": True,
    "migration_chain_unchanged": True,
    "app_only_recreate": True,
    "sessions_persist": True,
    "active_requests": 0,
    "request_admission_drained": True,
    "request_drain_source": "synthetic-test-only",
}


def blocked(name, mutate, reason):
    evidence = copy.deepcopy(BASE)
    mutate(evidence)
    reasons = module.evaluate(evidence)
    assert any(reason in item for item in reasons), (name, reasons)
    print(f"PASS {name}: BLOCKED")


base_reasons = module.evaluate(BASE)
assert "no trusted request-drain source is configured" in base_reasons, base_reasons
print("PASS evidence remains BLOCKED until a trusted drain source is implemented")
pr106 = copy.deepcopy(BASE)
pr106["changed_paths"] = [
    "app/admin/advent/2026/issue/page.tsx",
    "app/api/admin/advent/2026/issue/route.test.ts",
    "app/api/admin/advent/2026/issue/route.ts",
    "lib/repositories/advent-2026/PostgresAdvent2026Repository.ts",
    "lib/repositories/advent-2026/__tests__/advent-2026.postgres.test.ts",
]
assert module.evaluate(pr106) == ["no trusted request-drain source is configured"], module.evaluate(pr106)
print("PASS PR #106 file scope is app-only; live deployment remains BLOCKED on request drain")
blocked("wrong approval SHA", lambda e: e["approval"].update(sha="b" * 40), "exact target PR and SHA")
blocked("malformed target SHA", lambda e: e["target"].update(sha="z" * 40), "target SHA is missing or malformed")
blocked("wrong approver", lambda e: e["approval"].update(actor="other-user"), "repository owner")
blocked("failed exact-head CI", lambda e: e.update(exact_head_ci=False), "exact-head CI")
blocked("migration changed", lambda e: e["changed_paths"].append("drizzle/0054.sql"), "protected production scope")
blocked("Poker Clock integration changed", lambda e: e["changed_paths"].append("app/api/integrations/poker-clock/route.ts"), "protected production scope")
blocked("tournament accounting changed", lambda e: e["changed_paths"].append("app/api/tournaments/registration/route.ts"), "protected production scope")
blocked("admin tournament action changed", lambda e: e["changed_paths"].append("app/api/admin/tournaments/route.ts"), "protected production scope")
blocked("active requests", lambda e: e.update(active_requests=2), "active requests")
blocked("request count unknown", lambda e: e.update(active_requests=None), "active requests")
blocked("no request admission drain", lambda e: e.update(request_admission_drained=False), "new requests cannot be stopped")
blocked("session continuity unknown", lambda e: e.update(sessions_persist=False), "session continuity")
blocked("missing backup", lambda e: e.update(backup_readable=False), "backup")
blocked("missing rollback", lambda e: e.update(rollback_pair_valid=False), "rollback pair")
blocked("shared lock held", lambda e: e.update(shared_lock_available=False), "shared production lock")
blocked("untrusted request-drain assertion", lambda e: e.update(request_drain_source="operator-assertion"), "no trusted request-drain source")
print("All hotfix release policy cases passed.")
