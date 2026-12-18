import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const launcher = await readFile(new URL("../floor-print-agent-windows.cmd", import.meta.url), "utf8");

test("Windows launcher verifies and installs the native Sharp module", () => {
  assert.match(launcher, /require\('sharp'\)/);
  assert.match(launcher, /npm install --no-save --include=optional --no-audit --no-fund sharp/);
  assert.match(launcher, /Sharp is still unavailable/);
});

test("Windows launcher persists stderr and exit status without auto-restarting or printing", () => {
  assert.match(launcher, /agent\.log/);
  assert.match(launcher, /2>>"%FLOOR_AGENT_LOG%"/);
  assert.match(launcher, /EXIT code=%AGENT_EXIT%/);
  assert.match(launcher, /No automatic restart or print retry was run/);
});
