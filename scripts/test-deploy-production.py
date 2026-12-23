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
PAIR_IMAGE = "sha256:" + "3" * 64
PAIR_SHA = "c" * 40
PREVIOUS_SHA = "b" * 40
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
pair = os.environ.get("PAIR_IMAGE", "sha256:" + "3" * 64)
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
if os.environ["DEPLOY_TEST_MODE"].startswith("retention_"):
    if args[0] == "ps": sys.exit(0)
    if args[0] == "images":
        if os.environ["DEPLOY_TEST_MODE"] == "retention_pair":
            print(old + "\t" + "b" * 40 + "\n" + pair + "\t" + "c" * 40 + "\n" + "sha256:" + "4" * 64 + "\t" + "d" * 40)
        sys.exit(0)
    if args[0] == "inspect":
        if args[1] != "--format": sys.exit(0 if args[1] == "re-raise" else 1)
        fmt, target = args[2], args[3]
        if target == "re-raise":
            if "State.Status" in fmt: print("running")
            elif "Health.Status" in fmt: print("healthy")
            elif ".Image" in fmt: print(old)
            else: print("2026-01-01T00:00:00Z" if ".Created" in fmt else "100")
            sys.exit(0)
        if ".Created" in fmt: print("2026-01-01T00:00:00Z")
        elif ".Size" in fmt: print("100")
        else: print(target)
        sys.exit(0)
    if args[0] == "image":
        if args[1] == "inspect":
            print(state.get("rollback_tag", old)); sys.exit(0)
    sys.exit(99)
if args[0] == "pull":
    if os.environ["DEPLOY_TEST_MODE"] == "candidate_tampered_after_pull":
        (base / "docker-compose.deploy.123.1.yml").write_text("tampered after pull\n")
    sys.exit(0)
if args[0] == "images":
    print(old + " " + os.environ.get("PREVIOUS_SHA", "b" * 40))
    if os.environ["DEPLOY_TEST_MODE"] == "ambiguous_source": print(old + " " + "d" * 40)
    print(pair + " " + os.environ.get("PAIR_SHA", "c" * 40))
    print(new + " " + "a" * 40)
    sys.exit(0)
if args[0] == "tag":
    if args[2].endswith(":deploy-recovery"): (base / "recovery_tag").write_text(args[1])
    if args[2].endswith(":rollback-previous"):
        state["rollback_tag"] = args[1]; state_file.write_text(json.dumps(state))
    sys.exit(0)
if args[0] == "image":
    if args[1] == "rm":
        if args[2].endswith(":deploy-recovery"): (base / "recovery_tag").unlink(missing_ok=True)
        if args[2].endswith(":rollback-previous"):
            state.pop("rollback_tag", None); state_file.write_text(json.dumps(state))
        sys.exit(0)
    ref = args[2]
    if ref == os.environ.get("PAIR_IMAGE") and os.environ["DEPLOY_TEST_MODE"] == "missing_pair_image": sys.exit(1)
    if ref.endswith(":" + os.environ.get("PREVIOUS_SHA", "b" * 40)) and os.environ["DEPLOY_TEST_MODE"] == "source_ref_mismatch":
        print(pair); sys.exit(0)
    if ref.endswith(":rollback-previous"):
        if "rollback_tag" not in state: sys.exit(1)
        print(state["rollback_tag"]); sys.exit(0)
    print(new if ref.endswith(":" + "a" * 40) else (pair if ref == pair else old))
    sys.exit(0)
if args[0] == "inspect":
    fmt = args[args.index("--format") + 1]
    if "json .State" in fmt: print(json.dumps(state))
    elif "Config.Image" in fmt: print(state.get("ConfigImage", "ghcr.io/isawyou/re-raise:" + os.environ.get("PREVIOUS_SHA", "b" * 40)))
    else: print(state["Image"])
    sys.exit(0)
if args[0] == "compose":
    if "config" in args: sys.exit(0)
    if "up" in args:
        with (base / "compose_up_calls").open("a") as calls: calls.write(os.environ["RERAISE_IMAGE"] + "\n")
        image = os.environ["RERAISE_IMAGE"]
        is_new = image.endswith(":" + "a" * 40)
        if not is_new and os.environ["DEPLOY_TEST_MODE"] == "runtime_unavailable": sys.exit(1)
        state["Image"] = new if is_new else old
        state["ConfigImage"] = image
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
if args[0] == "exec":
    # The deploy-side tournament gate must receive a numeric result from the
    # same disposable-PostgreSQL-tested query used by Production Diagnostics.
    print("1" if os.environ["DEPLOY_TEST_MODE"] == "active_tournament" else "0")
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
        pair_tool = base / "rollback-pair.123.1.py"
        shutil.copy2(ROOT / "rollback-pair.py", pair_tool)
        canonical.write_text("old compose\n")
        candidate.write_text("new compose\n")
        newer_candidate.write_text("newer candidate\n")
        state = base / "state.json"
        state.write_text(json.dumps({"Status": "running", "Health": {"Status": "healthy"}, "Image": OLD,
                                     "ConfigImage": OLD if mode == "ambiguous_source" else "ghcr.io/isawyou/re-raise:" + PREVIOUS_SHA,
                                     "rollback_tag": OLD if mode == "pair_tag_mismatch" else PAIR_IMAGE}))
        pair_id = PAIR_SHA + ".1.1"
        subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "create", str(base), pair_id,
                        PAIR_IMAGE, PAIR_SHA, str(canonical)], check=True, capture_output=True, text=True)
        subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "set-current", str(base), pair_id], check=True)
        if mode == "pair_checksum_mismatch":
            (base / "rollback-pairs" / pair_id / "docker-compose.yml").write_text("altered compose\n")
        if mode == "stale_marker":
            state.write_text(json.dumps({"Status": "created", "Health": {"Status": "starting"}, "Image": NEW}))
            subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "recovery-write", str(base), OLD, pair_id], check=True)
            (base / "docker-compose.rollback.yml").write_text("old compose\n")
        env = os.environ | {
            "PATH": str(bindir) + os.pathsep + os.environ["PATH"],
            "DEPLOY_ROOT": str(base), "DEPLOY_LOCK_PATH": str(base / "lock"),
            "DEPLOY_TEST_DIR": str(base), "DEPLOY_TEST_MODE": mode,
            "DEPLOY_COMPOSE_SECONDS": "1", "DEPLOY_DOCKER_SECONDS": "2",
            "DEPLOY_HEALTH_SECONDS": "2", "DEPLOY_PULL_SECONDS": "2",
            "OLD_IMAGE": OLD, "NEW_IMAGE": NEW, "PAIR_IMAGE": PAIR_IMAGE, "PAIR_SHA": PAIR_SHA,
            "PREVIOUS_SHA": PREVIOUS_SHA,
        }
        checksum = hashlib.sha256(candidate.read_bytes()).hexdigest()
        pair_checksum = hashlib.sha256(pair_tool.read_bytes()).hexdigest()
        if mode == "checksum_mismatch":
            checksum = "0" * 64
        process = subprocess.Popen(["bash", str(SCRIPT), SHA, "ghcr.io/isawyou/re-raise", "123.1", checksum,
                                    str(pair_tool), pair_checksum], env=env,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        if mode == "interrupted":
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline and json.loads(state.read_text())["Status"] != "created":
                time.sleep(0.05)
            assert json.loads(state.read_text())["Status"] == "created", "forward recreate was not reached"
            process.send_signal(signal.SIGTERM)
        output, _ = process.communicate(timeout=10)
        if mode in ("success", "stale_marker", "rotation", "success_manual_rollback"):
            assert process.returncode == 0, output
            assert json.loads(state.read_text())["Image"] == NEW, output
            assert canonical.read_text() == "new compose\n", output
            current_pair = (base / "rollback-current").read_text().strip()
            manifest = json.loads(subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "validate",
                                                  str(base), current_pair], check=True, capture_output=True, text=True).stdout)
            assert manifest["image_id"] == OLD and manifest["source_release_sha"] == PREVIOUS_SHA, manifest
            assert (base / "rollback-pairs" / current_pair / "docker-compose.yml").read_text() == "old compose\n"
            assert json.loads(state.read_text())["rollback_tag"] == OLD
            assert not (base / "rollback-pairs" / pair_id).exists()
            if mode == "success_manual_rollback":
                manual = subprocess.run(["bash", str(ROOT / "rollback-production.sh")], env=env,
                                        capture_output=True, text=True, timeout=10)
                assert manual.returncode == 0, manual.stdout + manual.stderr
                rolled_state = json.loads(state.read_text())
                assert rolled_state["Image"] == OLD and rolled_state["ConfigImage"] == OLD, rolled_state
                assert canonical.read_text() == "old compose\n"
                next_candidate = base / "docker-compose.deploy.123.2.yml"
                next_tool = base / "rollback-pair.123.2.py"
                shutil.copy2(ROOT / "rollback-pair.py", next_tool)
                next_checksum = hashlib.sha256(next_candidate.read_bytes()).hexdigest()
                next_tool_checksum = hashlib.sha256(next_tool.read_bytes()).hexdigest()
                next_run = subprocess.run(["bash", str(SCRIPT), SHA, "ghcr.io/isawyou/re-raise", "123.2",
                                           next_checksum, str(next_tool), next_tool_checksum], env=env,
                                          capture_output=True, text=True, timeout=10)
                assert next_run.returncode == 0, next_run.stdout + next_run.stderr
                assert json.loads(state.read_text())["ConfigImage"] == "ghcr.io/isawyou/re-raise:" + SHA
                rotated = json.loads(subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "validate",
                                                     str(base), (base / "rollback-current").read_text().strip()],
                                                    capture_output=True, text=True, check=True).stdout)
                assert rotated["image_id"] == OLD and rotated["source_release_sha"] == PREVIOUS_SHA, rotated
        elif mode == "runtime_unavailable":
            assert process.returncode != 0, output
            recovery = json.loads((base / ".deploy-recovery-state").read_text())
            assert recovery["image_id"] == OLD and recovery["previous_pair_id"] == pair_id, output
            assert (base / "docker-compose.rollback.yml").read_text() == "old compose\n", output
            assert canonical.read_text() == "old compose\n", output
            assert (base / "recovery_tag").read_text() == OLD, output
        elif mode == "active_tournament":
            assert process.returncode != 0, output
            assert "Active-tournament gate blocked deploy" in output, output
            assert json.loads(state.read_text())["Image"] == OLD, output
            assert canonical.read_text() == "old compose\n", output
            assert not (base / "compose_up_calls").exists(), output
            assert not (base / ".deploy-recovery-state").exists(), output
            assert not list(base.glob("docker-compose.rollback.yml*")), output
            assert "Pulled" not in output, output
        elif mode in ("checksum_mismatch", "candidate_tampered_after_pull", "missing_pair_image", "pair_tag_mismatch", "pair_checksum_mismatch", "source_ref_mismatch", "ambiguous_source"):
            assert process.returncode != 0, output
            assert json.loads(state.read_text())["Image"] == OLD, output
            assert canonical.read_text() == "old compose\n", output
            assert not (base / ".deploy-recovery-state").exists(), output
            assert not (base / "compose_up_calls").exists(), output
            if mode != "pair_checksum_mismatch":
                assert (base / "rollback-current").read_text().strip() == pair_id
        elif mode == "restore_interrupted":
            assert process.returncode != 0, output
            assert canonical.read_text() == "old compose\n", output
            recovery = json.loads((base / ".deploy-recovery-state").read_text())
            assert recovery["image_id"] == OLD and recovery["previous_pair_id"] == pair_id, output
            assert (base / "docker-compose.rollback.yml").read_text() == "old compose\n", output
            assert (base / "recovery_tag").read_text() == OLD, output
            env["DEPLOY_TEST_MODE"] = "success"
            next_checksum = hashlib.sha256(newer_candidate.read_bytes()).hexdigest()
            next_pair_tool = base / "rollback-pair.123.2.py"
            shutil.copy2(ROOT / "rollback-pair.py", next_pair_tool)
            next_helper_checksum = hashlib.sha256(next_pair_tool.read_bytes()).hexdigest()
            next_run = subprocess.run(["bash", str(SCRIPT), SHA, "ghcr.io/isawyou/re-raise", "123.2", next_checksum,
                                       str(next_pair_tool), next_helper_checksum],
                                      env=env, capture_output=True, text=True, timeout=10)
            assert next_run.returncode == 0, next_run.stdout + next_run.stderr
            assert canonical.read_text() == "newer candidate\n", next_run.stdout
            assert not (base / ".deploy-recovery-state").exists(), next_run.stdout
        else:
            assert process.returncode != 0, (mode, output)
            current_state = json.loads(state.read_text())
            assert current_state["Status"] == "running" and current_state["Health"]["Status"] == "healthy" and current_state["Image"] == OLD, (mode, output)
            assert canonical.read_text() == "old compose\n", (mode, output)
            assert not (base / ".deploy-recovery-state").exists(), (mode, output)
            assert not (base / "docker-compose.rollback.yml").exists(), (mode, output)
            if mode in ("failure", "interrupted"):
                recovered_state = json.loads(state.read_text())
                assert recovered_state["ConfigImage"] == OLD, recovered_state
                env["DEPLOY_TEST_MODE"] = "success"
                next_candidate = base / "docker-compose.deploy.123.2.yml"
                next_tool = base / "rollback-pair.123.2.py"
                shutil.copy2(ROOT / "rollback-pair.py", next_tool)
                next_checksum = hashlib.sha256(next_candidate.read_bytes()).hexdigest()
                next_tool_checksum = hashlib.sha256(next_tool.read_bytes()).hexdigest()
                next_run = subprocess.run(["bash", str(SCRIPT), SHA, "ghcr.io/isawyou/re-raise", "123.2",
                                           next_checksum, str(next_tool), next_tool_checksum], env=env,
                                          capture_output=True, text=True, timeout=10)
                assert next_run.returncode == 0, next_run.stdout + next_run.stderr
                assert json.loads(state.read_text())["ConfigImage"] == "ghcr.io/isawyou/re-raise:" + SHA
        if mode == "restore_interrupted":
            assert candidate.read_text() == "new compose\n", mode
        elif mode in ("success_manual_rollback", "failure", "interrupted"):
            assert not newer_candidate.exists(), mode
            assert canonical.read_text() == "newer candidate\n", mode
        else:
            assert newer_candidate.read_text() == "newer candidate\n", mode
        print(f"PASS {mode}")


for scenario in ("success", "success_manual_rollback", "failure", "timeout", "interrupted", "stale_marker", "runtime_unavailable", "active_tournament", "checksum_mismatch", "candidate_tampered_after_pull", "restore_interrupted", "rotation", "missing_pair_image", "pair_tag_mismatch", "pair_checksum_mismatch", "source_ref_mismatch", "ambiguous_source"):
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
        marker = base / ".deploy-recovery-state"
        marker.write_text(json.dumps({"schema_version": 1, "image_id": OLD, "previous_pair_id": ""}) + "\n")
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


def test_retention_pair_protection():
    if int(subprocess.run(["bash", "-c", "echo ${BASH_VERSINFO[0]}"], capture_output=True, text=True).stdout) < 4:
        print("SKIP durable-pair retention integration: Bash 4+ required (runs on Ubuntu CI)")
        return
    with tempfile.TemporaryDirectory() as folder:
        base = pathlib.Path(folder)
        bindir = base / "bin"
        bindir.mkdir()
        compose = base / "docker-compose.yml"
        compose.write_text("compose for rollback\n")
        pair_id = PAIR_SHA + ".1.1"
        subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "create", str(base), pair_id,
                        PAIR_IMAGE, PAIR_SHA, str(compose)], check=True)
        subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "set-current", str(base), pair_id], check=True)
        state = base / "state.json"
        state.write_text(json.dumps({"Status": "running", "Health": {"Status": "healthy"}, "Image": OLD,
                                     "rollback_tag": PAIR_IMAGE}))
        docker = bindir / "docker"
        docker.write_text(MOCK)
        docker.chmod(0o755)
        env = os.environ | {"PATH": str(bindir) + os.pathsep + os.environ["PATH"],
                            "DEPLOY_TEST_DIR": str(base), "DEPLOY_TEST_MODE": "retention_pair",
                            "RERAISE_DEPLOY_ROOT": str(base), "RERAISE_PAIR_TOOL": str(ROOT / "rollback-pair.py"),
                            "OLD_IMAGE": OLD, "NEW_IMAGE": NEW, "PAIR_IMAGE": PAIR_IMAGE}
        result = subprocess.run(["bash", str(ROOT.parent / "maintenance/scripts/retention.sh"), "--dry-run"],
                                env=env, capture_output=True, text=True, timeout=10)
        assert result.returncode == 0, result.stdout + result.stderr
        delete_section = result.stdout.split("APP DELETE candidates:", 1)[1].split("MIGRATOR MODE:", 1)[0]
        assert "ghcr.io/isawyou/re-raise:" + PAIR_SHA not in delete_section, delete_section
        assert PAIR_IMAGE[7:19] in result.stdout, result.stdout
        print("PASS retention protects durable rollback image pair")


test_retention_pair_protection()


def test_pair_runtime_variable_inventory():
    with tempfile.TemporaryDirectory() as folder:
        root = pathlib.Path(folder)
        compose = root / "compose.yml"
        compose.write_text("services:\n  app:\n    environment:\n      - SESSION_SECRET=${SESSION_SECRET}\n      - OLD_PROVIDER_KEY=${OLD_PROVIDER_KEY:-}\n")
        pair_id = PAIR_SHA + ".2.1"
        subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "create", str(root), pair_id,
                        OLD, PAIR_SHA, str(compose)], check=True, capture_output=True, text=True)
        manifest_text = subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "validate",
                                        str(root), pair_id], check=True, capture_output=True, text=True).stdout
        manifest = json.loads(manifest_text)
        assert manifest["required_runtime_variable_names"] == ["SESSION_SECRET"], manifest
        assert set(manifest["runtime_variable_names"]) == {"SESSION_SECRET", "OLD_PROVIDER_KEY"}, manifest
        assert "synthetic-secret-value" not in manifest_text
        ok = subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "check-environment",
                             str(root), pair_id], input="SESSION_SECRET=synthetic-secret-value\n", capture_output=True, text=True)
        assert ok.returncode == 0, ok.stderr
        missing = subprocess.run([sys.executable, str(ROOT / "rollback-pair.py"), "check-environment",
                                  str(root), pair_id], input="OLD_PROVIDER_KEY=synthetic-secret-value\n", capture_output=True, text=True)
        assert missing.returncode != 0 and "SESSION_SECRET" in missing.stderr
        assert "synthetic-secret-value" not in missing.stderr
        print("PASS rollback manifest stores variable names only and fails closed on missing required variables")


test_pair_runtime_variable_inventory()
