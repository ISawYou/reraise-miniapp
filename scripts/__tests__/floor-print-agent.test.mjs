import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { classifyWindowsPrinter, createPrintAgent, createSystemPrinterAdapter, makeStableJobId, makeTicketText, resolveAllowedOrigins } from "../floor-print-agent.mjs";

const origin = "http://127.0.0.1:3032";
const ticket = { tournamentName: "Тестовый турнир · SHADOW", nickname: "Тестовый Игрок", ticketNumber: "S-0042", startingStack: 50000, kind: "seat", tableNumber: 3, seatNumber: 8, testLabel: true };

async function fixture(t, options = {}) {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), "reraise-print-agent-"));
  const codes = [];
  const { pairOrigin = origin, ...agentOptions } = options;
  const agent = await createPrintAgent({ stateDir, port: 0, pairingCode: "TEST-PAIR-42", onPairingCode: code => codes.push(code), ...agentOptions });
  t.after(async () => { await agent.close(); await rm(stateDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${agent.port}`;
  async function request(url, { method = "GET", body, token, requestOrigin = origin } = {}) {
    const response = await fetch(`${base}${url}`, { method, headers: { origin: requestOrigin, ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, data: await response.json() };
  }
  const paired = await request("/api/pair", { method: "POST", body: { code: codes[0] }, requestOrigin: pairOrigin });
  assert.equal(paired.status, 200);
  assert.equal((await stat(stateDir)).mode & 0o777, 0o700);
  assert.equal((await stat(path.join(stateDir, "state.json"))).mode & 0o777, 0o600);
  return { agent, stateDir, base, token: paired.data.token, request };
}

test("stable ticket identity and Russian branded content", () => {
  assert.equal(makeStableJobId({ sessionId: "sess-123456", eventSequence: 11, kind: "seat" }), "shadow:sess-123456:event:11:seat");
  const text = makeTicketText(ticket);
  for (const phrase of ["РЕРЕЙЗ", "Тестовый турнир", "ИГРОК: Тестовый Игрок", "СТОЛ 3", "МЕСТО 8", "S-0042", "50 000", "TEST"]) assert.ok(text.includes(phrase), phrase);
  assert.ok(!/Synthetic Floor|DPI|бумага|носитель/i.test(text));
});

test("pairing is single-use, loopback-only CORS is enforced and job creation is idempotent", async t => {
  const f = await fixture(t);
  const headers = { origin: "https://evil.invalid", "content-type": "application/json" };
  const rejectedOrigin = await fetch(`${f.base}/health`, { headers });
  assert.equal(rejectedOrigin.status, 403);
  assert.equal((await f.request("/health")).status, 200);
  assert.equal((await f.request("/health", { requestOrigin: "http://127.0.0.1:3031" })).status, 200);
  assert.equal((await f.request("/health", { requestOrigin: "http://127.0.0.1:3034" })).status, 200);
  const item = { id: "shadow:session-123:event:7:seat", kind: "seat", ticket };
  const first = await f.request("/api/jobs", { method: "POST", body: item, token: f.token });
  const duplicate = await f.request("/api/jobs", { method: "POST", body: item, token: f.token });
  assert.equal(first.status, 201);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.data.duplicate, true);
  assert.equal((await f.request("/api/jobs", { method: "POST", body: { ...item, ticket: { ...ticket, nickname: "Different" } }, token: f.token })).status, 409);
  assert.equal((await f.request("/api/jobs")).status, 401);
});

test("Windows LAN Front Desk origin passes exact-origin and Private Network Access preflight", async t => {
  const lanOrigin = "http://192.168.2.165:3042";
  const allowedOrigins = resolveAllowedOrigins(lanOrigin);
  const f = await fixture(t, { allowedOrigins });
  const preflight = await fetch(`${f.base}/health`, { method: "OPTIONS", headers: { origin: lanOrigin, "access-control-request-method": "GET", "access-control-request-private-network": "true" } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), lanOrigin);
  assert.equal(preflight.headers.get("access-control-allow-private-network"), "true");
  const accepted = await fetch(`${f.base}/health`, { headers: { origin: lanOrigin } });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.headers.get("access-control-allow-origin"), lanOrigin);
  const rejected = await fetch(`${f.base}/health`, { headers: { origin: "http://example.com" } });
  assert.equal(rejected.status, 403);
});

test("production HTTPS origin gets exact CORS preflight but an unpaired browser stays unauthorized", async t => {
  const f = await fixture(t);
  const productionOrigin = "https://re-raise.ru";
  const preflight = await fetch(`${f.base}/api/printers`, {
    method: "OPTIONS",
    headers: {
      origin: productionOrigin,
      "access-control-request-method": "GET",
      "access-control-request-headers": "authorization,content-type",
      "access-control-request-private-network": "true",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), productionOrigin);
  assert.equal(preflight.headers.get("access-control-allow-methods"), "GET,POST,OPTIONS");
  assert.equal(preflight.headers.get("access-control-allow-headers"), "content-type,authorization");
  assert.equal(preflight.headers.get("access-control-allow-private-network"), "true");

  const health = await fetch(`${f.base}/health`, { headers: { origin: productionOrigin } });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("access-control-allow-origin"), productionOrigin);
  const unpairedPrinters = await fetch(`${f.base}/api/printers`, { headers: { origin: productionOrigin } });
  assert.equal(unpairedPrinters.status, 401);
  assert.equal(unpairedPrinters.headers.get("access-control-allow-origin"), productionOrigin);

  const invalidPair = await f.request("/api/pair", { method: "POST", body: { code: "WRONG-CODE" }, requestOrigin: productionOrigin });
  assert.equal(invalidPair.status, 401);
  assert.equal((await f.request("/api/printers", { requestOrigin: productionOrigin })).status, 401);
});

test("an administrator can pair from the exact production origin and use the token-protected API", async t => {
  const f = await fixture(t, { pairOrigin: "https://re-raise.ru" });
  const printers = await f.request("/api/printers", { requestOrigin: "https://re-raise.ru", token: f.token });
  assert.equal(printers.status, 200);
  assert.ok(Array.isArray(printers.data.printers));
});

test("production CORS rejects lookalike, alternate-port and unrelated origins without ACAO", async t => {
  const f = await fixture(t);
  for (const requestOrigin of ["https://evil.invalid", "https://re-raise.ru.evil.invalid", "https://re-raise.ru:4431"]) {
    const response = await fetch(`${f.base}/health`, { headers: { origin: requestOrigin } });
    assert.equal(response.status, 403, requestOrigin);
    assert.equal(response.headers.get("access-control-allow-origin"), null, requestOrigin);
    const preflight = await fetch(`${f.base}/api/printers`, { method: "OPTIONS", headers: { origin: requestOrigin, "access-control-request-method": "GET" } });
    assert.equal(preflight.status, 403, requestOrigin);
    assert.equal(preflight.headers.get("access-control-allow-origin"), null, requestOrigin);
  }
});

test("production origin allowlist is exact and does not accept wildcard or URL variants", () => {
  const origins = resolveAllowedOrigins();
  assert.ok(origins.has("https://re-raise.ru"));
  for (const origin of ["https://www.re-raise.ru", "https://re-raise.ru:443", "https://re-raise.ru/", "https://re-raise.ru/path", "*"]) {
    assert.ok(!origins.has(origin), origin);
    assert.throws(() => resolveAllowedOrigins(origin), origin);
  }
});

test("print-agent additional CORS origins reject public, wildcard and non-origin URLs", () => {
  assert.ok(resolveAllowedOrigins("http://192.168.2.165:3042").has("http://192.168.2.165:3042"));
  for (const unsafe of ["*", "https://192.168.2.165:3042", "http://example.com", "http://192.168.2.165:3042/path", "http://192.168.2.165:3042/"]) {
    assert.throws(() => resolveAllowedOrigins(unsafe));
  }
});

test("Windows launcher defaults a fresh agent state to continuous 80 x 70 mm", async t => {
  const previous = Object.fromEntries(["FLOOR_PRINT_MEDIA_MODE", "FLOOR_PRINT_WIDTH_MM", "FLOOR_PRINT_HEIGHT_MM"].map(key => [key, process.env[key]]));
  process.env.FLOOR_PRINT_MEDIA_MODE = "continuous";
  process.env.FLOOR_PRINT_WIDTH_MM = "80";
  process.env.FLOOR_PRINT_HEIGHT_MM = "70";
  let f;
  try { f = await fixture(t); }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  assert.deepEqual((await f.request("/api/jobs", { token: f.token })).data.template, { widthMm: 80, heightMm: 70, mediaMode: "continuous" });
});

test("Windows adapter sends the rendered PNG to the Windows spooler at configured ticket dimensions", async () => {
  const calls = [];
  const adapter = createSystemPrinterAdapter({ platform: "win32", runCommand: async (...args) => { calls.push(args); return { stdout: "[]", stderr: "" }; } });
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const result = await adapter.submit({ printer: "XP-365B", text: "must not be printed", png, template: { widthMm: 80, heightMm: 70, mediaMode: "continuous" } });
  assert.equal(result.mode, "spooler_submitted");
  assert.match(result.details, /физическая печать не подтверждена/);
  const [command, args, options] = calls[0];
  assert.equal(command, "powershell.exe");
  assert.ok(args.includes("-NonInteractive"));
  assert.match(args.at(-1), /OpenStandardInput/);
  assert.match(args.at(-1), /Image\]::FromStream/);
  assert.match(args.at(-1), /DrawImage/);
  assert.match(args.at(-1), /PrinterResolutions.*203.*203/);
  assert.match(args.at(-1), /не предлагает разрешение 203/);
  assert.doesNotMatch(args.at(-1), /DrawString|Consolas/);
  assert.match(args.at(-1), /PaperSize\('RERAISE',\$w,\$h\)/);
  assert.deepEqual(options.input, png);
  assert.equal(options.env.FLOOR_PRINT_PRINTER, "XP-365B");
  assert.equal(options.env.FLOOR_PRINT_WIDTH_MM, "80");
  assert.equal(options.env.FLOOR_PRINT_HEIGHT_MM, "70");
});

test("Windows printer discovery uses PrintManagement with a CIM fallback and distinguishes printing from no paper", async () => {
  const calls = [];
  const adapter = createSystemPrinterAdapter({ platform: "win32", runCommand: async (...args) => { calls.push(args); return { stdout: JSON.stringify([{ Name: "Xprinter XP-365B", PrinterStatus: 4, WorkOffline: false, DetectedErrorState: 2 }]), stderr: "" }; } });
  assert.deepEqual(await adapter.list(), [{ name: "Xprinter XP-365B", status: "ready" }]);
  assert.match(calls[0][1].at(-1), /Get-Printer/);
  assert.match(calls[0][1].at(-1), /Get-CimInstance -ClassName Win32_Printer/);
  assert.match(calls[0][1].at(-1), /DetectedErrorState/);
  assert.equal(classifyWindowsPrinter({ PrinterStatus: 4, DetectedErrorState: 2 }), "ready");
  assert.equal(classifyWindowsPrinter({ PrinterStatus: 3, DetectedErrorState: 4 }), "paper_out");
  assert.equal(classifyWindowsPrinter({ PrinterStatus: 7 }), "disconnected");
  assert.equal(classifyWindowsPrinter({ PrinterStatus: 3, WorkOffline: true }), "disconnected");
  assert.equal(classifyWindowsPrinter({ PrinterStatus: 2 }), "disconnected", "unknown status must fail closed");
});

test("after agent restart the saved browser token reconnects; a fresh pairing code safely replaces it without losing settings or jobs", async t => {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), "reraise-print-pair-restart-"));
  let first = await createPrintAgent({ stateDir, port: 0, mode: "simulation", pairingCode: "FIRST-CODE", onPairingCode: () => {} });
  const firstBase = `http://127.0.0.1:${first.port}`;
  const firstPair = await fetch(`${firstBase}/api/pair`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: "FIRST-CODE" }) });
  const oldToken = (await firstPair.json()).token;
  assert.equal(firstPair.status, 200);
  const auth = { origin, authorization: `Bearer ${oldToken}`, "content-type": "application/json" };
  const configured = await fetch(`${firstBase}/api/template`, { method: "POST", headers: auth, body: JSON.stringify({ widthMm: 80, heightMm: 70, mediaMode: "continuous" }) });
  assert.equal(configured.status, 200);
  const item = { id: "shadow:restart-session:event:5:seat", kind: "seat", ticket };
  assert.equal((await fetch(`${firstBase}/api/jobs`, { method: "POST", headers: auth, body: JSON.stringify(item) })).status, 201);
  const firstInstance = first.instanceId;
  await first.close();

  const codes = [];
  const second = await createPrintAgent({ stateDir, port: 0, mode: "simulation", pairingCode: "SECOND-CODE", onPairingCode: code => codes.push(code) });
  t.after(async () => { await second.close(); await rm(stateDir, { recursive: true, force: true }); });
  assert.notEqual(second.instanceId, firstInstance);
  const secondBase = `http://127.0.0.1:${second.port}`;
  const restartedStateResponse = await fetch(`${secondBase}/api/jobs`, { headers: { origin, authorization: `Bearer ${oldToken}` } });
  const restartedState = await restartedStateResponse.json();
  assert.equal(restartedStateResponse.status, 200, "the already paired browser reconnects using its persisted token");
  assert.deepEqual(restartedState.template, { widthMm: 80, heightMm: 70, mediaMode: "continuous" });
  assert.equal(restartedState.jobs[0].id, item.id);
  assert.deepEqual(codes, ["SECOND-CODE"]);

  const recoveredPair = await fetch(`${secondBase}/api/pair`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: "SECOND-CODE" }) });
  assert.equal(recoveredPair.status, 200, "a fresh one-time pairing code recovers a browser that lost its token");
  const newToken = (await recoveredPair.json()).token;
  assert.notEqual(newToken, oldToken);
  assert.equal((await fetch(`${secondBase}/api/jobs`, { headers: { origin, authorization: `Bearer ${oldToken}` } })).status, 401);
  assert.equal((await fetch(`${secondBase}/api/jobs`, { headers: { origin, authorization: `Bearer ${newToken}` } })).status, 200);
  assert.equal((await fetch(`${secondBase}/api/pair`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: "SECOND-CODE" }) })).status, 401, "pairing code is single use");
});

test("simulation is explicitly not physical printing and duplicate print is blocked", async t => {
  const f = await fixture(t, { mode: "simulation" });
  const item = { id: "shadow:session-123:event:8:waitlist", kind: "waitlist", ticket: { ...ticket, kind: "waitlist", queueNumber: 12 } };
  await f.request("/api/jobs", { method: "POST", body: item, token: f.token });
  const printed = await f.request(`/api/jobs/${encodeURIComponent(item.id)}/print?printer=SIMULATED_PRINTER`, { method: "POST", token: f.token });
  assert.equal(printed.data.job.status, "simulated");
  assert.match(printed.data.job.message, /физической печати не было/);
  assert.equal((await f.request(`/api/jobs/${encodeURIComponent(item.id)}/print?printer=SIMULATED_PRINTER`, { method: "POST", token: f.token })).status, 409);
});

test("printer unavailable or paper out blocks submission without changing the source session", async t => {
  const f = await fixture(t, { mode: "spooler", adapter: { list: async () => [{ name: "XP-365B", status: "paper_out" }], submit: async () => { throw new Error("must not submit"); } } });
  const item = { id: "shadow:session-123:event:9:seat", kind: "seat", ticket };
  await f.request("/api/jobs", { method: "POST", body: item, token: f.token });
  const result = await f.request(`/api/jobs/${encodeURIComponent(item.id)}/print?printer=XP-365B`, { method: "POST", token: f.token });
  assert.equal(result.status, 409);
  assert.equal(result.data.job.status, "blocked_printer");
  assert.match(result.data.job.message, /нет бумаги/);
});

test("disconnected printer stays blocked; spooler acceptance is not physical confirmation", async t => {
  let submissions = 0;
  const f = await fixture(t, { mode: "spooler", adapter: { list: async () => [{ name: "XP-365B", status: "disconnected" }], submit: async () => { submissions += 1; return { mode: "spooler_submitted", details: "Accepted by test spooler" }; } } });
  const item = { id: "shadow:session-123:event:9:seat", kind: "seat", ticket };
  await f.request("/api/jobs", { method: "POST", body: item, token: f.token });
  const blocked = await f.request(`/api/jobs/${encodeURIComponent(item.id)}/print?printer=XP-365B`, { method: "POST", token: f.token });
  assert.equal(blocked.data.job.status, "blocked_printer");
  assert.equal(submissions, 0);
});

test("automatic submission rejects stale agent identity before touching the spooler", async t => {
  let submissions = 0;
  const f = await fixture(t, { mode: "spooler", adapter: { list: async () => [{ name: "XP-365B", status: "ready" }], submit: async () => { submissions += 1; return { mode: "spooler_submitted", details: "test spooler" }; } } });
  const item = { id: "shadow:session-123:event:10:seat", kind: "seat", ticket };
  await f.request("/api/jobs", { method: "POST", body: item, token: f.token });
  const stale = await f.request(`/api/jobs/${encodeURIComponent(item.id)}/print?printer=XP-365B&expectedInstanceId=stale-instance`, { method: "POST", token: f.token });
  assert.equal(stale.status, 409);
  assert.match(stale.data.error, /экземпляр агента изменился/i);
  assert.equal(stale.data.job.status, "queued");
  assert.equal(submissions, 0);
  const current = await f.request(`/api/jobs/${encodeURIComponent(item.id)}/print?printer=XP-365B&expectedInstanceId=${encodeURIComponent(f.agent.instanceId)}`, { method: "POST", token: f.token });
  assert.equal(current.status, 200);
  assert.equal(submissions, 1);
});

test("ready OS adapter receives the print request once and job remains spooler-only", async t => {
  let submissions = 0;
  const f = await fixture(t, { mode: "spooler", adapter: { list: async () => [{ name: "XP-365B", status: "ready" }], submit: async () => { submissions += 1; return { mode: "spooler_submitted", details: "Передано в тестовый spooler" }; } } });
  const item = { id: "shadow:session-123:event:12:seat", kind: "seat", ticket };
  await f.request("/api/jobs", { method: "POST", body: item, token: f.token });
  const submitted = await f.request(`/api/jobs/${encodeURIComponent(item.id)}/print?printer=XP-365B`, { method: "POST", token: f.token });
  assert.equal(submitted.data.job.status, "spooler_submitted");
  assert.equal(submissions, 1);
  assert.equal(submitted.data.job.physicalConfirmedAt, undefined);
  assert.match(submitted.data.job.previewDataUrl, /^data:image\/png;base64,/);
  assert.ok(Buffer.from(submitted.data.job.pngBase64, "base64").length > 1000);
});

test("concurrent print requests for the same stable job cannot submit twice", async t => {
  let submissions = 0;
  const f = await fixture(t, { mode: "spooler", adapter: { list: async () => { await new Promise(resolve => setTimeout(resolve, 30)); return [{ name: "XP-365B", status: "ready" }]; }, submit: async () => { submissions += 1; await new Promise(resolve => setTimeout(resolve, 20)); return { mode: "spooler_submitted", details: "Accepted once" }; } } });
  const item = { id: "shadow:session-123:event:13:seat", kind: "seat", ticket };
  await f.request("/api/jobs", { method: "POST", body: item, token: f.token });
  const results = await Promise.all([1, 2].map(() => f.request(`/api/jobs/${encodeURIComponent(item.id)}/print?printer=XP-365B`, { method: "POST", token: f.token })));
  assert.equal(submissions, 1);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
});

test("uncertain output after restart is never retried automatically; explicit reprint gets a new ID", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "reraise-print-restart-"));
  const stateFile = path.join(dir, "state.json");
  const id = "shadow:session-123:event:10:seat";
  await writeFile(stateFile, JSON.stringify({ version: 1, token: "stored-token", template: { widthMm: 80, heightMm: 112 }, jobs: [{ id, kind: "seat", ticket, text: makeTicketText(ticket), status: "submitting" }] }));
  const codes = [];
  const agent = await createPrintAgent({ stateDir: dir, port: 0, pairingCode: "RESTART-42", onPairingCode: code => codes.push(code), mode: "simulation" });
  t.after(async () => { await agent.close(); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${agent.port}`;
  const headers = { origin, authorization: "Bearer stored-token" };
  const listing = await fetch(`${base}/api/jobs`, { headers });
  const stored = await listing.json();
  assert.equal(stored.jobs[0].status, "uncertain");
  const forbidden = await fetch(`${base}/api/jobs/${encodeURIComponent(id)}/print?printer=SIMULATED_PRINTER`, { method: "POST", headers });
  assert.equal(forbidden.status, 409);
  const noConfirm = await fetch(`${base}/api/jobs/${encodeURIComponent(id)}/reprint`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ confirmDuplicatePossible: false }) });
  assert.equal(noConfirm.status, 400);
  const confirmed = await fetch(`${base}/api/jobs/${encodeURIComponent(id)}/reprint`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ confirmDuplicatePossible: true }) });
  const copy = await confirmed.json();
  assert.equal(confirmed.status, 201);
  assert.notEqual(copy.job.id, id);
  assert.equal(copy.job.parentId, id);
  assert.match((await readFile(stateFile, "utf8")), /uncertain/);
});

test("configurable ticket dimensions are validated and persisted", async t => {
  const f = await fixture(t);
  assert.equal((await f.request("/api/template", { method: "POST", token: f.token, body: { widthMm: 80, heightMm: 120, mediaMode: "label" } })).status, 200);
  assert.equal((await f.request("/api/template", { method: "POST", token: f.token, body: { widthMm: 10, heightMm: 120, mediaMode: "label" } })).status, 400);
  assert.equal((await f.request("/api/template", { method: "POST", token: f.token, body: { widthMm: 80, heightMm: 70, mediaMode: "continuous" } })).status, 200);
  assert.equal((await f.request("/api/template", { method: "POST", token: f.token, body: { widthMm: 80, heightMm: 120, mediaMode: "continuous" } })).status, 400);
  const listing = await f.request("/api/jobs", { token: f.token });
  assert.deepEqual(listing.data.template, { widthMm: 80, heightMm: 70, mediaMode: "continuous" });
});

test("CUPS receives one 203 dpi continuous PNG job with no gap sensing and manual tear-off", async () => {
  const calls = [];
  const adapter = createSystemPrinterAdapter({ platform: "darwin", runCommand: async (...args) => { calls.push(args); return { stdout: "request id is Xprinter_XP_365B-73 (1 file(s))\n", stderr: "" }; } });
  const png = Buffer.from([137, 80, 78, 71]);
  const submitted = await adapter.submit({ printer: "Xprinter_XP_365B", png, text: "ignored for graphics", template: { widthMm: 80, heightMm: 70, mediaMode: "continuous" } });
  assert.equal(submitted.spoolerJobId, "Xprinter_XP_365B-73");
  assert.match(submitted.details, /физического выхода/);
  const [command, args, options] = calls[0];
  assert.equal(command, "lp");
  assert.ok(args.includes("media=Custom.80x70mm"));
  assert.ok(args.includes("PaperType=Continue"));
  assert.ok(args.includes("MediaMethod=Direct"));
  assert.ok(args.includes("Resolution=203dpi"));
  assert.ok(args.includes("PostAction=TearOff"));
  assert.ok(args.includes("copies=1"));
  assert.ok(args.includes("document-format=image/png"));
  assert.ok(!args.some(value => String(value).startsWith("GapsHeight=")));
  assert.ok(!args.includes("Cut"));
  assert.equal(options.input, png);
});

test("legacy label mode remains 80 by 120 with label gap sensing", async () => {
  const calls = [];
  const adapter = createSystemPrinterAdapter({ platform: "darwin", runCommand: async (...args) => { calls.push(args); return { stdout: "", stderr: "" }; } });
  await adapter.submit({ printer: "Xprinter_XP_365B", png: Buffer.from([1]), text: "", template: { widthMm: 80, heightMm: 120, mediaMode: "label" } });
  const args = calls[0][1];
  assert.ok(args.includes("media=Custom.80x120mm"));
  assert.ok(args.includes("PaperType=LabelGaps"));
  assert.ok(args.includes("GapsHeight=3"));
});

test("CUPS printer discovery accepts localized macOS Russian lpstat output", async () => {
  const adapter = createSystemPrinterAdapter({ platform: "darwin", runCommand: async command => ({ stdout: command === "lpstat" ? "принтер Xprinter_XP_365B свободен. включен с момента сегодня\n" : "принтер Xprinter_XP_365B свободен\n", stderr: "" }) });
  assert.deepEqual(await adapter.list(), [{ name: "Xprinter_XP_365B", status: "ready" }]);
});

test("same state directory is exclusive and is released on close", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "reraise-agent-lock-"));
  const agent = await createPrintAgent({ stateDir: dir, port: 0, onPairingCode: () => {} });
  t.after(async () => { await agent.close(); await rm(dir, { recursive: true, force: true }); });
  await assert.rejects(createPrintAgent({ stateDir: dir, port: 0, onPairingCode: () => {} }), /уже запущен/);
  await agent.close();
  const replacement = await createPrintAgent({ stateDir: dir, port: 0, onPairingCode: () => {} });
  await replacement.close();
});

test("expired pairing token is rejected and health requests a new pairing", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "reraise-agent-expiry-"));
  await writeFile(path.join(dir, "state.json"), JSON.stringify({ version: 1, token: "expired-token", tokenExpiresAt: Date.now() - 1, jobs: [], template: { widthMm: 80, heightMm: 112 } }));
  const agent = await createPrintAgent({ stateDir: dir, port: 0, onPairingCode: () => {} });
  t.after(async () => { await agent.close(); await rm(dir, { recursive: true, force: true }); });
  const health = await fetch(`http://127.0.0.1:${agent.port}/health`).then(r => r.json());
  assert.equal(health.paired, false);
  const result = await fetch(`http://127.0.0.1:${agent.port}/api/jobs`, { headers: { authorization: "Bearer expired-token", origin } });
  assert.equal(result.status, 401);
});

test("print formatter and event ticket use immutable event facts", async () => {
  const { ticketFromShadowEvent, formatFloorTicket } = await import("../../lib/floor-print-ticket.mjs");
  const event = { payload: { result: { participantId: "p-1", participantNumber: 7, displayName: "Игрок", ticketNumber: "S-0007", tournamentName: "Тест · SHADOW", tournamentStartsAt: "2026-12-17T09:00:00.000Z", issuedAt: "2026-12-17T09:01:00.000Z", startingStack: 50000, tableNumber: 2, seatNumber: 4 } } };
  const ticket = ticketFromShadowEvent(event, "seat");
  assert.deepEqual(ticket, { tournamentName: "Тест · SHADOW", tournamentStartsAt: "2026-12-17T09:00:00.000Z", issuedAt: "2026-12-17T09:01:00.000Z", nickname: "Игрок", ticketNumber: "S-0007", startingStack: 50000, kind: "seat", testLabel: true, tableNumber: 2, seatNumber: 4 });
  event.payload.result.tableNumber = undefined;
  assert.equal(ticket.tableNumber, 2);
  assert.equal(ticketFromShadowEvent({ payload: { result: { participantId: "p-1" } } }, "seat"), null);
  const text = formatFloorTicket(ticket);
  assert.match(text, /СТОЛ 2  ·  МЕСТО 4/);
  assert.match(text, /Игрок/);
});
