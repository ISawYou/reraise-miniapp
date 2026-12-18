#!/usr/bin/env node
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import { createConnection } from "node:net";
import path from "node:path";
import postgres from "postgres";

const root = process.cwd();
const stateDir = process.env.FLOOR_OWNER_STATE_DIR || "/private/tmp/reraise-floor-owner-state";
const stateFile = path.join(stateDir, "sandbox.json");
const agentDir = path.join(stateDir, "print-agent");
const browserProfiles = path.join(stateDir, "chromium-profiles");
const appUrl = process.env.FLOOR_OWNER_APP_URL || "http://127.0.0.1:3032";
const authPort = Number(process.env.FLOOR_OWNER_AUTH_PORT || "3033");
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Локальная disposable DATABASE_URL не задана.");
const db = new URL(databaseUrl);
if (!new Set(["127.0.0.1", "localhost", "::1", "[::1]"]).has(db.hostname) || !/(dev|test|sandbox)/i.test(db.pathname)) throw new Error("Safety stop: разрешена только loopback БД с именем dev/test/sandbox.");

const sql = postgres(databaseUrl, { max: 1 });
const getJson = async (url, init) => {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${response.status} ${data.error ?? response.statusText}`);
  return data;
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const portIsListening = port => new Promise(resolve => {
  const socket = createConnection({ host: "127.0.0.1", port });
  socket.once("connect", () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});
const readJson = async (file, fallback) => { try { return JSON.parse(await readFile(file, "utf8")); } catch (error) { if (error?.code === "ENOENT") return fallback; throw error; } };
let server;
let printAgent;
let authServer;
let browserLaunches = [];

try {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  await mkdir(browserProfiles, { recursive: true, mode: 0o700 });
  const [schema] = await sql`SELECT to_regclass('public.floor_shadow_sessions') AS sessions`;
  if (!schema?.sessions) throw new Error("В disposable БД не применена миграция Shadow Floor. Запустите Finder launcher ещё раз после проверки локальной цепочки миграций.");

  let state = await readJson(stateFile, null);
  if (!state) state = {
    adminId: randomUUID(),
    frontDeskId: randomUUID(),
    pitBossId: randomUUID(),
    dealerId: randomUUID(),
    sessionSecret: randomBytes(32).toString("hex"),
  };
  const actors = [
    { id: state.adminId, name: "SYNTHETIC SUPER ADMIN", role: "admin" },
    { id: state.frontDeskId, name: "SYNTHETIC FRONT DESK", role: "operator" },
    { id: state.pitBossId, name: "SYNTHETIC PIT BOSS", role: "operator" },
    { id: state.dealerId, name: "SYNTHETIC DEALER", role: "player" },
  ];
  for (const actor of actors) await sql`INSERT INTO players (id, display_name, role) VALUES (${actor.id}, ${actor.name}, ${actor.role}) ON CONFLICT (id) DO NOTHING`;
  await sql`INSERT INTO dealer_profiles (player_id, is_active, hourly_rate_rub) VALUES (${state.dealerId}, true, 0) ON CONFLICT (player_id) DO UPDATE SET is_active = true`;

  const appEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    NODE_ENV: "development",
    DATABASE_URL: databaseUrl,
    DATABASE_PROVIDER: "postgres",
    NEXT_PUBLIC_SUPABASE_URL: "https://sandbox.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-placeholder-not-a-credential",
    SESSION_SECRET: state.sessionSecret,
    RERAISE_SHADOW_FLOOR_ENABLED: "true",
    NEXT_TELEMETRY_DISABLED: "1",
    HOSTNAME: "127.0.0.1",
    PORT: String(new URL(appUrl).port || "80"),
  };
  let appReady = false;
  let appPortOccupied = false;
  const appPort = Number(new URL(appUrl).port || "80");
  for (let attempt = 0; attempt < 20; attempt += 1) {
    appPortOccupied = await portIsListening(appPort);
    if (!appPortOccupied) break;
    try { appReady = (await fetch(`${appUrl}/login`, { signal: AbortSignal.timeout(800) })).ok; } catch { /* an existing server may still be warming */ }
    if (appReady) break;
    await sleep(500);
  }
  if (!appReady && appPortOccupied) throw new Error("На порту 3032 уже есть локальный сервер, но он не готов. Второй Next.js не запускаю; сохраните текущую песочницу и проверьте её журнал.");
  if (!appReady) {
    server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(appPort)], { cwd: root, env: appEnv, stdio: "inherit" });
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (server.exitCode !== null) throw new Error("Next.js sandbox завершился до запуска.");
      try { if ((await fetch(`${appUrl}/login`, { signal: AbortSignal.timeout(1000) })).ok) { appReady = true; break; } } catch { /* local Next compile is still starting */ }
      await sleep(1000);
    }
    if (!appReady) throw new Error("Локальный интерфейс не открылся на 127.0.0.1:3032.");
  }

  const cookie = (actorId) => `${actorId}.${createHmac("sha256", state.sessionSecret).update(actorId).digest("hex")}`;
  const adminHeaders = { cookie: `reraise_session=${cookie(state.adminId)}`, "content-type": "application/json" };
  const postAdmin = async (route, body, key) => getJson(`${appUrl}${route}`, { method: "POST", headers: { ...adminHeaders, "idempotency-key": key }, body: JSON.stringify(body) });

  // Keep the previous owner QA session untouched. Create a distinct clean session
  // whenever the last one has already been used by the owner.
  let session = null;
  if (state.ownerQaSessionId) {
    try { session = await getJson(`${appUrl}/api/admin/floor-control/shadow/sessions/${state.ownerQaSessionId}`, { headers: adminHeaders }); } catch { session = null; }
    if (session) {
      const arrivals = session.participants.filter(player => player.arrivedAt).length;
      const occupied = session.tables.reduce((sum, table) => sum + table.seats.filter(seat => seat.participant).length, 0);
      const pkoCheck = await getJson(`${appUrl}/api/admin/floor-control/shadow/staff/sessions/${state.ownerQaSessionId}/pko`, { headers: { cookie: `reraise_session=${cookie(state.pitBossId)}` } }).catch(() => ({ events: [true] }));
      if (session.session.status !== "active" || session.participants.length !== 20 || arrivals || occupied || session.queue.length || pkoCheck.events?.length || session.tables.filter(table => table.state === "open").length !== 2) session = null;
    }
  }
  if (!session) {
    const created = await postAdmin("/api/admin/floor-control/shadow/sessions", { permanentTenTableNumber: 1, preparedTableCount: 2, tournamentName: "TEST · PKO — owner seating QA", tournamentStartsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(), startingStack: 50000 }, `owner-qa-create-${randomUUID()}`);
    state.ownerQaSessionId = created.sessionId;
    state.ownerQaGrantIds = [randomUUID(), randomUUID(), randomUUID()];
    state.ownerQaGrantsCreated = false;
    session = await getJson(`${appUrl}/api/admin/floor-control/shadow/sessions/${state.ownerQaSessionId}`, { headers: adminHeaders });
    let revision = session.session.revision;
    for (let number = 1; number <= 20; number += 1) {
      const participant = await postAdmin(`/api/admin/floor-control/shadow/sessions/${state.ownerQaSessionId}/commands`, { command: "add_participant", expectedRevision: revision }, `owner-qa-player-${number}-${state.ownerQaSessionId}`);
      revision = participant.revision;
    }
    session = await getJson(`${appUrl}/api/admin/floor-control/shadow/sessions/${state.ownerQaSessionId}`, { headers: adminHeaders });
    revision = session.session.revision;
    const grants = [
      { actorId: state.frontDeskId, capability: "front_desk", tableId: null },
      { actorId: state.pitBossId, capability: "pit_boss", tableId: null },
      { actorId: state.dealerId, capability: "dealer_view", tableId: session.tables[0]?.id },
    ];
    for (const [index, grant] of grants.entries()) {
      const saved = await postAdmin("/api/admin/floor-control/shadow/staff-grants", {
        sessionId: state.ownerQaSessionId, expectedRevision: revision, targetActorId: grant.actorId,
        capability: grant.capability, tableId: grant.tableId, grantId: state.ownerQaGrantIds[index],
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
      }, `owner-qa-grant-${index}-${state.ownerQaSessionId}`);
      revision = saved.revision;
    }
    state.ownerQaGrantsCreated = true;
    await writeFile(stateFile, JSON.stringify(state, null, 2), { mode: 0o600 });
    session = await getJson(`${appUrl}/api/admin/floor-control/shadow/sessions/${state.ownerQaSessionId}`, { headers: adminHeaders });
  }
  const sessionId = state.ownerQaSessionId;
  const sessionRoute = `/api/admin/floor-control/shadow/sessions/${sessionId}`;
  await writeFile(stateFile, JSON.stringify(state, null, 2), { mode: 0o600 });

  const printUrl = "http://127.0.0.1:3917";
  const skipPrintAgent = process.env.FLOOR_OWNER_SKIP_PRINT_AGENT === "true";
  let printHealth = null;
  const printStatePath = path.join(agentDir, "state.json");
  let token = null;
  if (!skipPrintAgent) {
    try { printHealth = await fetch(`${printUrl}/health`, { signal: AbortSignal.timeout(600) }).then(response => response.json()); } catch { /* agent is not running */ }
  }
  if (!skipPrintAgent && !printHealth) {
    printAgent = spawn(process.execPath, [path.join(root, "scripts/floor-print-agent.mjs")], {
      cwd: root,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, FLOOR_PRINT_MODE: "spooler", FLOOR_PRINT_AGENT_PORT: "3917", FLOOR_PRINT_STATE_DIR: agentDir },
      stdio: ["ignore", "pipe", "inherit"],
    });
    let output = "";
    printAgent.stdout.setEncoding("utf8");
    printAgent.stdout.on("data", chunk => { output = `${output}${chunk}`.slice(-3000); });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (printAgent.exitCode !== null) throw new Error(`Print Agent не запустился: ${output.trim()}`);
      try { printHealth = await fetch(`${printUrl}/health`, { signal: AbortSignal.timeout(700) }).then(response => response.json()); if (printHealth.available) break; } catch { /* wait for local agent */ }
      await sleep(100);
    }
    if (!printHealth?.available || printHealth.mode !== "spooler") throw new Error("Print Agent не подтвердил режим системного spooler.");
    let agentState = await readJson(printStatePath, {});
    token = agentState.token;
    if (!printHealth.paired || !token) {
      const pairCode = output.match(/Код подключения локального агента: ([A-F0-9]{8})/)?.[1];
      if (!pairCode) throw new Error("Print Agent не выдал одноразовый код подключения.");
      const paired = await getJson(`${printUrl}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: pairCode }) });
      token = paired.token;
    }
    if (!token) throw new Error("Не удалось подтвердить токен локального Print Agent.");
    await writeFile(path.join(stateDir, "agent-token"), token, { mode: 0o600 });
  } else if (!skipPrintAgent) {
    if (printHealth.mode !== "spooler") throw new Error("На 3917 уже работает не-spooler агент. Второй агент не запускаю.");
    const agentState = await readJson(printStatePath, {});
    token = agentState.token || (await readFile(path.join(stateDir, "agent-token"), "utf8")).trim();
    if (!token) throw new Error("Токен подключённого Print Agent недоступен; печать не разблокирована.");
  }
  if (skipPrintAgent) console.log("Print Agent не запускался и не опрашивался: принтер физически отключён; очередь не отправлялась.");
  else {
    const agentHeaders = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const template = { widthMm: 80, heightMm: 70, mediaMode: "continuous" };
    await getJson(`${printUrl}/api/template`, { method: "POST", headers: agentHeaders, body: JSON.stringify(template) });
    const printers = await getJson(`${printUrl}/api/printers`, { headers: agentHeaders });
    const printer = printers.printers.find(item => item.name === "Xprinter_XP_365B" && item.status === "ready");
    if (printer) console.log(`Print Agent: ${printHealth.mode}, paired=${printHealth.paired}; XP-365B ready; continuous 80 mm; automatic print OFF. No ticket was submitted to CUPS.`);
    else console.log(`Print Agent: ${printHealth.mode}, paired=${printHealth.paired}; XP-365B отсутствует в CUPS (${printers.printers.map(item=>item.name).join(", ") || "список пуст"}). Печать заблокирована до восстановления принтера; задание не отправлялось.`);
  }

  const authBase = `http://127.0.0.1:${authPort}`;
  let reuseAuthBridge = false;
  try {
    const bridgeCheck = await fetch(`${authBase}/frontdesk`, { redirect: "manual", signal: AbortSignal.timeout(600) });
    const bridgeBody = await bridgeCheck.text();
    reuseAuthBridge = bridgeCheck.status === 200 && Boolean(bridgeCheck.headers.get("set-cookie")) && bridgeBody.includes(`sessionId=${sessionId}`);
  } catch { /* start the local-only role bridge below */ }
  if (!reuseAuthBridge) authServer = http.createServer((request, response) => {
    const role = new URL(request.url || "/", `http://127.0.0.1:${authPort}`).pathname.slice(1);
    const destinations = {
      admin: { id: state.adminId, url: `/admin/floor-control/shadow?sessionId=${sessionId}`, localStorageToken: token },
      frontdesk: { id: state.frontDeskId, url: `/admin/floor-control/shadow/staff?sessionId=${sessionId}`, localStorageToken: token },
      pitboss: { id: state.pitBossId, url: `/admin/floor-control/shadow/staff?sessionId=${sessionId}` },
      dealer: { id: state.dealerId, url: `/dealer/shadow-floor?sessionId=${sessionId}` },
    };
    const target = destinations[role];
    if (!target) { response.writeHead(404); response.end("Not found"); return; }
    const signature = createHmac("sha256", state.sessionSecret).update(target.id).digest("hex");
    const destination = new URL(target.url, appUrl);
    destination.searchParams.set("sandboxRole", role);
    destination.searchParams.set("rolePort", String(authPort));
    if (target.localStorageToken) destination.hash = `floorAgent=${encodeURIComponent(target.localStorageToken)}`;
    const nextUrl = destination.toString();
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "set-cookie": `reraise_session=${target.id}.${signature}; Path=/; HttpOnly; SameSite=Lax` });
    response.end(`<!doctype html><meta charset="utf-8"><title>RERAISE local sandbox</title><p>Открывается локальная synthetic-песочница…</p><script>location.replace(${JSON.stringify(nextUrl)})</script>`);
  });
  if (authServer) await new Promise((resolve, reject) => { authServer.once("error", reject); authServer.listen(authPort, "127.0.0.1", resolve); });

  const chromeApp = process.env.FLOOR_CHROMIUM_APP || "/Users/boss/Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app";
  const windows = ["frontdesk"];
  for (const role of windows) {
    const roleUrl = `http://127.0.0.1:${authPort}/${role}`;
    if (process.env.FLOOR_OWNER_REUSE_EXISTING_CHROME === "true") {
      const child = spawn("/usr/bin/osascript", [
        "-e", 'tell application id "com.google.chrome.for.testing" to activate',
        "-e", `tell application id "com.google.chrome.for.testing" to set URL of active tab of front window to ${JSON.stringify(roleUrl)}`,
      ], { stdio: "inherit" });
      const exitCode = await new Promise(resolve => child.once("exit", code => resolve(code)));
      if (exitCode !== 0) throw new Error("Не удалось открыть Front Desk в уже существующем окне Chromium.");
      browserLaunches.push(`${role} (existing window)`);
    } else {
      const profile = path.join(browserProfiles, role);
      await mkdir(profile, { recursive: true });
      const child = spawn("/usr/bin/open", ["-a", chromeApp, "--args", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", roleUrl], { stdio: "ignore", detached: true });
      child.unref();
      browserLaunches.push(role);
    }
    await sleep(350);
  }

  const pitBossCookie = `reraise_session=${cookie(state.pitBossId)}`;
  const pkoUrl = `${appUrl}/api/admin/floor-control/shadow/staff/sessions/${sessionId}/pko`;
  const pko = await getJson(pkoUrl, { headers: { cookie: pitBossCookie } });
  session = await getJson(`${appUrl}${sessionRoute}`, { headers: adminHeaders });
  const seatCount = session.tables.reduce((sum, table) => sum + table.seats.filter(seat => seat.enabled).length, 0);
  const preparedTables = session.tables.filter(table => table.state === "open").length;
  const occupied = session.tables.reduce((sum, table) => sum + table.seats.filter(seat => seat.participant).length, 0);
  const arrived = session.participants.filter(player => player.arrivedAt).length;
  const queued = session.queue.length;
  if (session.participants.length !== 20 || arrived !== 0 || occupied !== 0 || queued !== 0 || session.tables.length !== 5 || preparedTables !== 2 || seatCount !== 46 || pko.events?.length || pko.startingBounty !== 10) throw new Error(`Unsafe clean owner QA session: ${JSON.stringify({ participants: session.participants.length, arrived, occupied, queued, tables: session.tables.length, preparedTables, seats: seatCount, pkoEvents: pko.events?.length, startingBounty: pko.startingBounty })}`);
  console.log(`Готово: один экран Chromium · ${appUrl}; чистая сессия ${sessionId}: 20 записанных synthetic игроков, приходов 0, мест 0, очередь 0; 2 подготовленных из 5 столов, мест 46; PKO пустой, стартовый баунти 10. Роли переключаются через верхнюю локальную панель.`);
  console.log("Front Desk: автопечать OFF. Принтер отключён; локальный agent runner пропущен. Билетные события и preview остаются синтетическими, задания не создавались и не отправлялись.");
  await new Promise(resolve => { process.once("SIGINT", resolve); process.once("SIGTERM", resolve); });
} finally {
  if (authServer) await new Promise(resolve => authServer.close(resolve));
  if (server && server.exitCode === null) { server.kill("SIGTERM"); await Promise.race([new Promise(resolve => server.once("exit", resolve)), sleep(2500)]); if (server.exitCode === null) server.kill("SIGKILL"); }
  if (printAgent && printAgent.exitCode === null) { printAgent.kill("SIGTERM"); await Promise.race([new Promise(resolve => printAgent.once("exit", resolve)), sleep(2500)]); if (printAgent.exitCode === null) printAgent.kill("SIGKILL"); }
  await sql.end();
}
