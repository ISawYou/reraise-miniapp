#!/usr/bin/env python3
"""Isolated process-level failure tests; no Docker, VPS, or network access."""
import json
import hashlib
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parent
SCRIPT = ROOT / "deploy-production.sh"
SHA = "a" * 40
OLD = "sha256:" + "1" * 64
NEW = "sha256:" + "2" * 64
GNU_TIMEOUT = bool(shutil.which("timeout") and "GNU coreutils" in subprocess.run(
    ["timeout", "--version"], capture_output=True, text=True).stdout)
if sys.platform == "linux":
    assert GNU_TIMEOUT, "Linux CI must exercise real GNU timeout"
print("Timeout backend:", "real GNU coreutils" if GNU_TIMEOUT else "isolated compatibility shim")

MOCK = r'''#!/usr/bin/env python3
import hashlib, json, os, pathlib, signal, subprocess, sys, time
name = pathlib.Path(sys.argv[0]).name
args = sys.argv[1:]
base = pathlib.Path(os.environ["DEPLOY_TEST_DIR"])
state_file = base / "state.json"
state = json.loads(state_file.read_text())
old = os.environ["OLD_IMAGE"]
new = os.environ["NEW_IMAGE"]
if name == "flock": sys.exit(0)
if name == "sha256sum":
    path = pathlib.Path(args[0]); print(hashlib.sha256(path.read_bytes()).hexdigest(), path)
    sys.exit(0)
if name == "mv":
    src, dst = [pathlib.Path(x) for x in args if x != "-f"]
    src.replace(dst)
    if ".restore." in src.name and os.environ["DEPLOY_TEST_MODE"] == "restore_interrupted":
        flag = base / "restore_signal_sent"
        if not flag.exists():
            flag.write_text("yes")
            os.kill(os.getppid(), signal.SIGTERM)
    sys.exit(0)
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
if os.environ["DEPLOY_TEST_MODE"] == "retention_marker":
    if args[0] in ("ps", "images"): sys.exit(0)
    if args[0] == "inspect": sys.exit(1)
    sys.exit(99)
if args[0] == "pull":
    if os.environ["DEPLOY_TEST_MODE"] == "candidate_tampered_after_pull":
        (base / "docker-compose.deploy.123.1.yml").write_text("tampered after pull\n")
    sys.exit(0)
if args[0] == "tag":
    if args[2].endswith(":deploy-recovery"): (base / "recovery_tag").write_text(args[1])
    sys.exit(0)
if args[0] == "image":
    if args[1] == "rm":
        (base / "recovery_tag").unlink(missing_ok=True)
        sys.exit(0)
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
        with (base / "compose_up_calls").open("a") as calls: calls.write(os.environ["RERAISE_IMAGE"] + "\n")
        image = os.environ["RERAISE_IMAGE"]
        is_new = image.endswith(":" + "a" * 40)
        if not is_new and os.environ["DEPLOY_TEST_MODE"] == "runtime_unavailable": sys.exit(1)
        state["Image"] = new if is_new else old
        state["Status"] = "created" if is_new else "running"
        state["Health"]["Status"] = "starting" if is_new else "healthy"
        state_file.write_text(json.dumps(state))
        if is_new and os.environ["DEPLOY_TEST_MODE"] in ("timeout", "interrupted"):
            time.sleep(10)
        if is_new and os.environ["DEPLOY_TEST_MODE"] in ("failure", "runtime_unavailable", "restore_interrupted"): sys.exit(1)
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
        names = ["docker", "curl", "flock", "sha256sum", "mv"]
        if not GNU_TIMEOUT:
            names.append("timeout")
        for name in names:
            path = bindir / name
            path.write_text(MOCK)
            path.chmod(0o755)
        canonical = base / "docker-compose.yml"
        candidate = base / "docker-compose.deploy.123.1.yml"
        newer_candidate = base / "docker-compose.deploy.123.2.yml"
        canonical.write_text("old compose\n")
        candidate.write_text("new compose\n")
        newer_candidate.write_text("newer candidate\n")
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
        checksum = hashlib.sha256(candidate.read_bytes()).hexdigest()
        if mode == "checksum_mismatch":
            checksum = "0" * 64
        process = subprocess.Popen(["bash", str(SCRIPT), SHA, "ghcr.io/isawyou/re-raise", "123.1", checksum], env=env,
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
            assert (base / "recovery_tag").read_text() == OLD, output
        elif mode in ("checksum_mismatch", "candidate_tampered_after_pull"):
            assert process.returncode != 0, output
            assert json.loads(state.read_text())["Image"] == OLD, output
            assert canonical.read_text() == "old compose\n", output
            assert not (base / ".deploy-recovery-image").exists(), output
            assert not (base / "compose_up_calls").exists(), output
        elif mode == "restore_interrupted":
            assert process.returncode != 0, output
            assert canonical.read_text() == "old compose\n", output
            assert (base / ".deploy-recovery-image").read_text().strip() == OLD, output
            assert (base / "docker-compose.rollback.yml").read_text() == "old compose\n", output
            assert (base / "recovery_tag").read_text() == OLD, output
            env["DEPLOY_TEST_MODE"] = "success"
            next_checksum = hashlib.sha256(newer_candidate.read_bytes()).hexdigest()
            next_run = subprocess.run(["bash", str(SCRIPT), SHA, "ghcr.io/isawyou/re-raise", "123.2", next_checksum],
                                      env=env, capture_output=True, text=True, timeout=10)
            assert next_run.returncode == 0, next_run.stdout + next_run.stderr
            assert canonical.read_text() == "newer candidate\n", next_run.stdout
            assert not (base / ".deploy-recovery-image").exists(), next_run.stdout
        else:
            assert process.returncode != 0, (mode, output)
            assert json.loads(state.read_text()) == {"Status": "running", "Health": {"Status": "healthy"}, "Image": OLD}, (mode, output)
            assert canonical.read_text() == "old compose\n", (mode, output)
            assert not (base / ".deploy-recovery-image").exists(), (mode, output)
            assert not (base / "docker-compose.rollback.yml").exists(), (mode, output)
        if mode == "restore_interrupted":
            assert candidate.read_text() == "new compose\n", mode
        else:
            assert newer_candidate.read_text() == "newer candidate\n", mode
        print(f"PASS {mode}")


for scenario in ("success", "failure", "timeout", "interrupted", "stale_marker", "runtime_unavailable", "checksum_mismatch", "candidate_tampered_after_pull", "restore_interrupted"):
    run_case(scenario)


def test_retention_marker():
    if int(subprocess.run(["bash", "-c", "echo ${BASH_VERSINFO[0]}"], capture_output=True, text=True).stdout) < 4:
        print("SKIP retention marker integration: Bash 4+ required (runs on Ubuntu CI)")
        return
    with tempfile.TemporaryDirectory() as folder:
        base = pathlib.Path(folder)
        bindir = base / "bin"
        bindir.mkdir()
        state = base / "state.json"
        state.write_text(json.dumps({"Status": "running", "Health": {"Status": "healthy"}, "Image": OLD}))
        docker = bindir / "docker"
        docker.write_text(MOCK)
        docker.chmod(0o755)
        marker = base / ".deploy-recovery-image"
        marker.write_text(OLD + "\n")
        env = os.environ | {"PATH": str(bindir) + os.pathsep + os.environ["PATH"],
                            "DEPLOY_TEST_DIR": str(base), "DEPLOY_TEST_MODE": "retention_marker",
                            "RERAISE_RECOVERY_MARKER": str(marker), "OLD_IMAGE": OLD, "NEW_IMAGE": NEW}
        result = subprocess.run(["bash", str(ROOT.parent / "maintenance/scripts/retention.sh"), "--dry-run"],
                                env=env, capture_output=True, text=True, timeout=10)
        assert result.returncode == 0, result.stdout + result.stderr
        assert "re-raise deployment recovery is pending" in result.stdout, result.stdout
        assert "SKIPPED (recovery pending)" in result.stdout, result.stdout
        print("PASS retention marker protects re-raise image")


test_retention_marker()
