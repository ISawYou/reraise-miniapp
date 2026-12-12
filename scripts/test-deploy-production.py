#!/usr/bin/env python3
"""Isolated process-level failure tests; no Docker, VPS, or network access."""
import json
import os
import pathlib
import signal
import subprocess
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parent
SCRIPT = ROOT / "deploy-production.sh"
SHA = "a" * 40
OLD = "sha256:" + "1" * 64
NEW = "sha256:" + "2" * 64

MOCK = r'''#!/usr/bin/env python3
import json, os, pathlib, signal, subprocess, sys, time
name = pathlib.Path(sys.argv[0]).name
args = sys.argv[1:]
base = pathlib.Path(os.environ["DEPLOY_TEST_DIR"])
state_file = base / "state.json"
state = json.loads(state_file.read_text())
old = os.environ["OLD_IMAGE"]
new = os.environ["NEW_IMAGE"]
if name == "flock": sys.exit(0)
if name == "timeout":
    args = [x for x in args if not x.startswith("--signal=") and not x.startswith("--kill-after=")]
    seconds = float(args.pop(0).rstrip("s"))
    try: sys.exit(subprocess.run(args, timeout=seconds).returncode)
    except subprocess.TimeoutExpired: sys.exit(124)
if name == "curl":
    if state["Status"] != "running" or state["Health"]["Status"] != "healthy": sys.exit(22)
    if "-w" in args: print("200", end="")
    elif args[-1].endswith("/api/health"): print('{"ok":true}', end="")
    sys.exit(0)
if name != "docker": sys.exit(99)
if args[0] == "pull": sys.exit(0)
if args[0] == "tag": sys.exit(0)
if args[0] == "image":
    ref = args[2]
    print(new if ref.endswith(":" + "a" * 40) else old)
    sys.exit(0)
if args[0] == "inspect":
    fmt = args[args.index("--format") + 1]
    print(json.dumps(state) if "json .State" in fmt else state["Image"])
    sys.exit(0)
if args[0] == "compose":
    if "config" in args: sys.exit(0)
    if "up" in args:
        image = os.environ["RERAISE_IMAGE"]
        is_new = image.endswith(":" + "a" * 40)
        if not is_new and os.environ["DEPLOY_TEST_MODE"] == "runtime_unavailable": sys.exit(1)
        state["Image"] = new if is_new else old
        state["Status"] = "created" if is_new else "running"
        state["Health"]["Status"] = "starting" if is_new else "healthy"
        state_file.write_text(json.dumps(state))
        if is_new and os.environ["DEPLOY_TEST_MODE"] in ("timeout", "interrupted"):
            time.sleep(10)
        if is_new and os.environ["DEPLOY_TEST_MODE"] in ("failure", "runtime_unavailable"): sys.exit(1)
        state["Status"] = "running"
        state["Health"]["Status"] = "healthy"
        state_file.write_text(json.dumps(state))
        sys.exit(0)
sys.exit(99)
'''


def run_case(mode):
    with tempfile.TemporaryDirectory() as folder:
        base = pathlib.Path(folder)
        bindir = base / "bin"
        bindir.mkdir()
        for name in ("docker", "curl", "flock", "timeout"):
            path = bindir / name
            path.write_text(MOCK)
            path.chmod(0o755)
        canonical = base / "docker-compose.yml"
        candidate = base / "docker-compose.deploy.yml"
        canonical.write_text("old compose\n")
        candidate.write_text("new compose\n")
        state = base / "state.json"
        state.write_text(json.dumps({"Status": "running", "Health": {"Status": "healthy"}, "Image": OLD}))
        if mode == "stale_marker":
            state.write_text(json.dumps({"Status": "created", "Health": {"Status": "starting"}, "Image": NEW}))
            (base / ".deploy-recovery-image").write_text(OLD + "\n")
            (base / "docker-compose.rollback.yml").write_text("old compose\n")
        env = os.environ | {
            "PATH": str(bindir) + os.pathsep + os.environ["PATH"],
            "DEPLOY_ROOT": str(base), "DEPLOY_LOCK_PATH": str(base / "lock"),
            "DEPLOY_TEST_DIR": str(base), "DEPLOY_TEST_MODE": mode,
            "DEPLOY_COMPOSE_SECONDS": "1", "DEPLOY_DOCKER_SECONDS": "2",
            "DEPLOY_HEALTH_SECONDS": "2", "DEPLOY_PULL_SECONDS": "2",
            "OLD_IMAGE": OLD, "NEW_IMAGE": NEW,
        }
        process = subprocess.Popen(["bash", str(SCRIPT), SHA, "ghcr.io/isawyou/re-raise"], env=env,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        if mode == "interrupted":
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline and json.loads(state.read_text())["Status"] != "created":
                time.sleep(0.05)
            assert json.loads(state.read_text())["Status"] == "created", "forward recreate was not reached"
            process.send_signal(signal.SIGTERM)
        output, _ = process.communicate(timeout=10)
        if mode in ("success", "stale_marker"):
            assert process.returncode == 0, output
            assert json.loads(state.read_text())["Image"] == NEW, output
            assert canonical.read_text() == "new compose\n", output
        elif mode == "runtime_unavailable":
            assert process.returncode != 0, output
            assert (base / ".deploy-recovery-image").read_text().strip() == OLD, output
            assert (base / "docker-compose.rollback.yml").read_text() == "old compose\n", output
            assert canonical.read_text() == "old compose\n", output
        else:
            assert process.returncode != 0, (mode, output)
            assert json.loads(state.read_text()) == {"Status": "running", "Health": {"Status": "healthy"}, "Image": OLD}, (mode, output)
            assert canonical.read_text() == "old compose\n", (mode, output)
            assert not (base / ".deploy-recovery-image").exists(), (mode, output)
            assert not (base / "docker-compose.rollback.yml").exists(), (mode, output)
        print(f"PASS {mode}")


for scenario in ("success", "failure", "timeout", "interrupted", "stale_marker", "runtime_unavailable"):
    run_case(scenario)
