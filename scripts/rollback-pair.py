#!/usr/bin/env python3
"""Atomic, secret-free durable image/Compose rollback-pair metadata."""
import hashlib
import json
import os
import pathlib
import re
import shutil
import sys
import tempfile


def fail(message):
    raise SystemExit(message)


def atomic_text(path: pathlib.Path, value: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix=path.name + ".tmp.", dir=path.parent)
    try:
        with os.fdopen(fd, "w") as stream:
            stream.write(value)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def pair_path(root, pair_id):
    if not re.fullmatch(r"[0-9a-f]{40}\.[0-9]+\.[0-9]+", pair_id):
        fail("Invalid rollback pair ID")
    return root / "rollback-pairs" / pair_id


def validate(root, pair_id):
    path = pair_path(root, pair_id)
    manifest = json.loads((path / "manifest.json").read_text())
    compose = path / "docker-compose.yml"
    digest = hashlib.sha256(compose.read_bytes()).hexdigest()
    if manifest.get("schema_version") != 1 or manifest.get("pair_id") != pair_id:
        fail("Invalid rollback manifest identity")
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", manifest.get("image_id", "")):
        fail("Invalid rollback image ID")
    if not re.fullmatch(r"[0-9a-f]{40}", manifest.get("source_release_sha", "")):
        fail("Invalid rollback source SHA")
    if digest != manifest.get("compose_sha256"):
        fail("Rollback Compose checksum mismatch")
    if not isinstance(manifest.get("runtime_variable_names"), list) or not all(
        isinstance(x, str) and re.fullmatch(r"[A-Z][A-Z0-9_]*", x)
        for x in manifest["runtime_variable_names"]
    ):
        fail("Invalid runtime variable-name inventory")
    if not isinstance(manifest.get("required_runtime_variable_names"), list) or not all(
        isinstance(x, str) and re.fullmatch(r"[A-Z][A-Z0-9_]*", x)
        for x in manifest["required_runtime_variable_names"]
    ):
        fail("Invalid required runtime variable-name inventory")
    return manifest


def main():
    command, root_text, *args = sys.argv[1:]
    root = pathlib.Path(root_text)
    if command == "create":
        pair_id, image_id, source_sha, compose_arg = args
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
            fail("Invalid rollback image ID")
        if not re.fullmatch(r"[0-9a-f]{40}", source_sha):
            fail("Invalid source release SHA")
        dest = pair_path(root, pair_id)
        if dest.exists():
            fail("Rollback pair already exists")
        root.joinpath("rollback-pairs").mkdir(parents=True, exist_ok=True)
        stage = pathlib.Path(tempfile.mkdtemp(prefix=pair_id + ".tmp.", dir=root / "rollback-pairs"))
        try:
            compose = pathlib.Path(compose_arg)
            shutil.copy2(compose, stage / "docker-compose.yml")
            body = (stage / "docker-compose.yml").read_bytes()
            text = body.decode("utf-8")
            matches = list(re.finditer(r"\$\{([A-Z][A-Z0-9_]*)(?:(?::[-+?]|[-+?])[^}]*)?\}", text))
            names = sorted({match.group(1) for match in matches})
            names += sorted(set(re.findall(r"(?m)^\s*-\s*([A-Z][A-Z0-9_]*)=", text)) - set(names))
            required = sorted({match.group(1) for match in matches
                               if not (match.group(0).startswith("${" + match.group(1) + ":-")
                                       or match.group(0).startswith("${" + match.group(1) + "-"))})
            manifest = {
                "schema_version": 1,
                "pair_id": pair_id,
                "image_id": image_id,
                "source_release_sha": source_sha,
                "compose_sha256": hashlib.sha256(body).hexdigest(),
                "runtime_variable_names": sorted(names),
                "required_runtime_variable_names": required,
            }
            (stage / "manifest.json").write_text(json.dumps(manifest, sort_keys=True, indent=2) + "\n")
            validate_stage = json.loads((stage / "manifest.json").read_text())
            if hashlib.sha256((stage / "docker-compose.yml").read_bytes()).hexdigest() != validate_stage["compose_sha256"]:
                fail("Staged rollback Compose checksum mismatch")
            os.rename(stage, dest)
        finally:
            if stage.exists():
                shutil.rmtree(stage)
        print(str(dest))
    elif command == "validate":
        manifest = validate(root, args[0])
        print(json.dumps(manifest, sort_keys=True))
    elif command == "get-image":
        print(validate(root, args[0])["image_id"])
    elif command == "get-source-sha":
        print(validate(root, args[0])["source_release_sha"])
    elif command == "check-environment":
        manifest = validate(root, args[0])
        available = {line.partition("=")[0] for line in sys.stdin.read().splitlines() if "=" in line}
        missing = sorted(set(manifest["required_runtime_variable_names"]) - available)
        if missing:
            print("Missing runtime variable names: " + ", ".join(missing), file=sys.stderr)
            raise SystemExit(1)
    elif command == "get-current":
        pointer = root / "rollback-current"
        if pointer.exists():
            value = pointer.read_text().strip()
            if value:
                validate(root, value)
                print(value)
    elif command == "set-current":
        value = args[0]
        if value:
            validate(root, value)
            atomic_text(root / "rollback-current", value + "\n")
        else:
            (root / "rollback-current").unlink(missing_ok=True)
    elif command == "recovery-write":
        image_id, prior_pair = args
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
            fail("Invalid recovery image ID")
        if prior_pair:
            validate(root, prior_pair)
        atomic_text(root / ".deploy-recovery-state", json.dumps({
            "schema_version": 1, "image_id": image_id, "previous_pair_id": prior_pair
        }, sort_keys=True) + "\n")
    elif command == "recovery-read":
        state = json.loads((root / ".deploy-recovery-state").read_text())
        if state.get("schema_version") != 1 or not re.fullmatch(r"sha256:[0-9a-f]{64}", state.get("image_id", "")):
            fail("Invalid recovery state")
        prior = state.get("previous_pair_id", "")
        if prior:
            validate(root, prior)
        print(json.dumps(state, sort_keys=True))
    elif command == "recovery-clear":
        (root / ".deploy-recovery-state").unlink(missing_ok=True)
    else:
        fail("Unknown rollback-pair command")


if __name__ == "__main__":
    main()
