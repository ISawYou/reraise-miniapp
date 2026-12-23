#!/usr/bin/env python3
"""Run the exact release-gate SQL from diagnostics and deploy on disposable PostgreSQL."""
import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent
MARKERS = re.compile(
    r"-- TOURNAMENT_RELEASE_GATE_QUERY_BEGIN\s*(.*?)\s*"
    r"-- TOURNAMENT_RELEASE_GATE_QUERY_END",
    re.DOTALL,
)


def query_from(path: pathlib.Path) -> str:
    matches = MARKERS.findall(path.read_text())
    assert len(matches) == 1, f"Expected one gate query in {path.name}, found {len(matches)}"
    return matches[0].strip().rstrip(";")


diagnostics_query = query_from(ROOT / "production-diagnostics-readonly.sh")
deploy_query = query_from(ROOT / "deploy-production.sh")
assert diagnostics_query == deploy_query, "Diagnostics and automatic deploy gates diverged"

fixtures = [
    ("future_arrival_marker_only", """
        INSERT INTO public.tournaments VALUES ('future-arrival', 'open', now() + interval '3 days');
        INSERT INTO public.tournament_attendance VALUES ('future-arrival', true, now());
    """, 0),
    ("future_no_activity", """
        INSERT INTO public.tournaments VALUES ('future-idle', 'open', now() + interval '3 days');
    """, 0),
    ("future_live_entry", """
        INSERT INTO public.tournaments VALUES ('future-live', 'open', now() + interval '3 days');
        INSERT INTO public.tournament_live_entries VALUES ('future-live', true);
    """, 1),
    ("future_elimination", """
        INSERT INTO public.tournaments VALUES ('future-elim', 'open', now() + interval '3 days');
        INSERT INTO public.tournament_player_eliminations VALUES ('future-elim', true);
    """, 1),
    ("future_pko_event", """
        INSERT INTO public.tournaments VALUES ('future-pko', 'open', now() + interval '3 days');
        INSERT INTO public.tournament_pko_events VALUES ('future-pko');
    """, 1),
    ("current_tournament", """
        INSERT INTO public.tournaments VALUES ('current-id', 'open', now() - interval '1 minute');
    """, 1),
    ("unfinished_past_tournament", """
        INSERT INTO public.tournaments VALUES ('unfinished-id', 'closed', now() - interval '2 days');
    """, 1),
    ("future_closed_arrival_marker_only", """
        INSERT INTO public.tournaments VALUES ('future-closed', 'closed', now() + interval '3 days');
        INSERT INTO public.tournament_attendance VALUES ('future-closed', true, now());
    """, 0),
    ("completed_tournament", """
        INSERT INTO public.tournaments VALUES ('completed-id', 'completed', now() - interval '2 days');
        INSERT INTO public.tournament_pko_events VALUES ('completed-id');
    """, 0),
]

sql = [
    "BEGIN;",
    "CREATE TABLE public.tournaments (id text PRIMARY KEY, status text NOT NULL, start_at timestamptz NOT NULL);",
    "CREATE TABLE public.tournament_attendance (tournament_id text, arrived boolean, arrived_at timestamptz);",
    "CREATE TABLE public.tournament_live_entries (tournament_id text, arrived boolean);",
    "CREATE TABLE public.tournament_player_eliminations (tournament_id text, eliminated boolean);",
    "CREATE TABLE public.tournament_pko_events (tournament_id text);",
]
for name, fixture_sql, expected in fixtures:
    sql.append("TRUNCATE public.tournaments, public.tournament_attendance, public.tournament_live_entries, public.tournament_player_eliminations, public.tournament_pko_events;")
    sql.append(fixture_sql)
    sql.append(f"SELECT '{name}=' || ({diagnostics_query})::text;")
sql.append("ROLLBACK;")

result = subprocess.run(
    ["psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"],
    input="\n".join(sql),
    text=True,
    capture_output=True,
    check=True,
    timeout=30,
)
actual = {}
for row in result.stdout.splitlines():
    key, value = row.strip().split("=", 1)
    actual[key] = int(value)
expected = {name: count for name, _, count in fixtures}
assert actual == expected, f"Tournament gate mismatch: expected {expected}, got {actual}"
for name, _, count in fixtures:
    print(f"PASS {name}: blocking_count={count}")
print("PASS diagnostics and automatic deploy use identical SQL")
