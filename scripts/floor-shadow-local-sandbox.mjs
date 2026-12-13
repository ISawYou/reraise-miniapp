import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { chromium } from "@playwright/test";

function readLocalEnv() {
  // The one-click demo supplies its own disposable DATABASE_URL; do not inspect
  // an unrelated .env.local (which may contain private or production settings).
  if (process.env.DATABASE_URL !== undefined) return;
  try {
    for (const raw of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const assignment = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=/);
      if (assignment && assignment[1] !== "DATABASE_URL") {
        throw new Error("Safety stop: .env.local contains other settings. Run this in a clean sandbox checkout with only a local DATABASE_URL.");
      }
      const match = line.match(/^(?:export\s+)?DATABASE_URL=(.*)$/);
      if (!match || process.env.DATABASE_URL !== undefined) continue;
      let value = match[1].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      process.env.DATABASE_URL = value;
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
}

readLocalEnv();
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Set DATABASE_URL for a disposable local sandbox DB first.");
const sandboxPort = Number(process.env.FLOOR_SHADOW_SANDBOX_PORT || "3031");
const integratedStaffMode = process.env.FLOOR_SHADOW_SANDBOX_STAFF === "true";
if (!Number.isInteger(sandboxPort) || sandboxPort < 1024 || sandboxPort > 65535) throw new Error("FLOOR_SHADOW_SANDBOX_PORT must be a local TCP port from 1024 through 65535.");
const parsedUrl = new URL(databaseUrl);
if (!new Set(["localhost", "127.0.0.1", "::1", "[::1]"]).has(parsedUrl.hostname) || !/(dev|test|sandbox)/i.test(parsedUrl.pathname)) {
  throw new Error("Safety stop: DATABASE_URL must target a loopback host and a database name containing dev, test, or sandbox.");
}

const sql = postgres(databaseUrl, { max: 1 });
const actorId = randomUUID();
const staffActors = integratedStaffMode ? [
  { id: randomUUID(), displayName: "SYNTHETIC FRONT DESK", role: "operator" },
  { id: randomUUID(), displayName: "SYNTHETIC PIT BOSS", role: "operator" },
  { id: randomUUID(), displayName: "SYNTHETIC DEALER", role: "player" },
] : [];
const sessionSecret = randomBytes(32).toString("hex");
let server;
let browser;
let printAgent;
let printAgentStateDir;
let printAgentToken;
try {
  const [schema] = await sql`SELECT to_regclass('public.floor_shadow_sessions') AS sessions`;
  if (!schema?.sessions) throw new Error("Shadow schema is missing. Apply the repository migrations to this disposable local DB first.");
  await sql`INSERT INTO players (id, display_name, role) VALUES (${actorId}, 'SYNTHETIC FLOOR ADMIN', 'admin') ON CONFLICT (id) DO NOTHING`;
  if (integratedStaffMode) {
    for (const staff of staffActors) {
      await sql`INSERT INTO players (id, display_name, role) VALUES (${staff.id}, ${staff.displayName}, ${staff.role}) ON CONFLICT (id) DO NOTHING`;
    }
    await sql`INSERT INTO dealer_profiles (player_id, is_active, hourly_rate_rub) VALUES (${staffActors[2].id}, true, 0) ON CONFLICT (player_id) DO UPDATE SET is_active = true`;
  }

  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    NODE_ENV: "development",
    DATABASE_URL: databaseUrl,
    DATABASE_PROVIDER: "postgres",
    // Some legacy modules initialize a Supabase client at import time. These
    // inert reserved-domain values satisfy that initialization; sandbox routes
    // are forced to PostgreSQL and must never use a real Supabase project.
    NEXT_PUBLIC_SUPABASE_URL: "https://sandbox.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-placeholder-not-a-credential",
    SESSION_SECRET: sessionSecret,
    RERAISE_SHADOW_FLOOR_ENABLED: "true",
    NEXT_TELEMETRY_DISABLED: "1",
    HOSTNAME: "127.0.0.1",
    PORT: String(sandboxPort),
  };
  server = spawn("npm", ["run", "dev", "--", "--hostname", "127.0.0.1", "--port", String(sandboxPort)], { env, stdio: "inherit" });
  const baseUrl = `http://127.0.0.1:${sandboxPort}`;
  let ready = false;
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Next.js sandbox exited before becoming ready.");
    try { if ((await fetch(`${baseUrl}/login`)).ok) { ready = true; break; } } catch { /* wait for dev server */ }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error(`Next.js sandbox did not become ready at ${baseUrl}`);

  if (integratedStaffMode) {
    const printAgentUrl = "http://127.0.0.1:3917";
    try {
      const existing = await fetch(`${printAgentUrl}/health`);
      if (existing.ok) throw new Error("На 127.0.0.1:3917 уже работает агент печати. Для безопасной демо-симуляции остановите его вручную; текущий процесс не будет затронут.");
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("На 127.0.0.1:3917")) throw error;
      // No agent answers on the loopback port; start a dedicated simulation instance.
    }
    printAgentStateDir = await mkdtemp(path.join(tmpdir(), "reraise-floor-print-agent-demo-"));
    printAgent = spawn(process.execPath, [path.join(process.cwd(), "scripts/floor-print-agent.mjs")], {
      cwd: process.cwd(),
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, FLOOR_PRINT_MODE: "simulation", FLOOR_PRINT_AGENT_PORT: "3917", FLOOR_PRINT_STATE_DIR: printAgentStateDir },
      stdio: ["ignore", "pipe", "inherit"],
    });
    let output = "";
    let pairingCode = "";
    let childAgentReady = false;
    printAgent.stdout.setEncoding("utf8");
    printAgent.stdout.on("data", chunk => {
      output = `${output}${chunk}`.slice(-4000);
      pairingCode = output.match(/Код подключения локального агента: ([A-F0-9]{8})/)?.[1] ?? pairingCode;
      childAgentReady ||= output.includes("Локальный агент печати слушает только 127.0.0.1:3917 (simulation)");
    });
    for (let attempt = 0; attempt < 100 && (!pairingCode || !childAgentReady); attempt += 1) {
      if (printAgent.exitCode !== null) throw new Error(`Simulation print agent failed to start: ${output.trim()}`);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!pairingCode || !childAgentReady || printAgent.exitCode !== null) throw new Error("Не удалось запустить локального агента в безопасном simulation-режиме.");
    const health = await fetch(`${printAgentUrl}/health`).then(response => response.json());
    if (health.mode !== "simulation" || !health.available || printAgent.exitCode !== null) throw new Error("Локальный агент не подтвердил simulation-режим; pairing отменён.");
    const pairing = await fetch(`${printAgentUrl}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: pairingCode }) });
    const pairingResult = await pairing.json();
    if (!pairing.ok || typeof pairingResult.token !== "string") throw new Error(`Не удалось безопасно подключить simulation-агента: ${pairingResult.error ?? pairing.status}`);
    printAgentToken = pairingResult.token;
    console.log("Локальная тестовая печать подключена в Simulation; физическая печать отключена.");
  }

  browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  if (printAgentToken) await context.addInitScript(token => localStorage.setItem("reraise.floor.print.agent.token.v1", token), printAgentToken);
  async function addActorCookie(browserContext, id) {
    const signature = createHmac("sha256", sessionSecret).update(id).digest("hex");
    await browserContext.addCookies([{ name: "reraise_session", value: `${id}.${signature}`, url: baseUrl, httpOnly: true, secure: false, sameSite: "Lax" }]);
  }
  await addActorCookie(context, actorId);
  const page = await context.newPage();

  async function post(url, body, key) {
    const response = await page.request.post(`${baseUrl}${url}`, { headers: { "content-type": "application/json", "idempotency-key": key }, data: body });
    const data = await response.json();
    if (!response.ok()) throw new Error(`${response.status()} ${data.error ?? "sandbox request failed"}`);
    return data;
  }

  const session = await post("/api/admin/floor-control/shadow/sessions", { permanentTenTableNumber: 1 }, `local-sandbox-${Date.now()}`);
  let revision = session.revision;
  const sessionUrl = `/api/admin/floor-control/shadow/sessions/${session.sessionId}`;
  for (let number = 1; number <= 45; number += 1) {
    const commandUrl = `${sessionUrl}/commands`;
    const participant = await post(commandUrl, { command: "add_participant", expectedRevision: revision }, `sandbox-add-${number}-${Date.now()}`);
    revision = participant.revision;
    const arrival = await post(commandUrl, { command: "simulate_arrival", participantId: participant.participantId, expectedRevision: revision }, `sandbox-arrive-${number}-${Date.now()}`);
    revision = arrival.revision;
    const queued = await post(commandUrl, { command: "queue_participant", participantId: participant.participantId, expectedRevision: revision }, `sandbox-queue-${number}-${Date.now()}`);
    revision = queued.revision;
  }
  for (let index = 0; index < 40; index += 1) {
    const response = await page.request.get(`${baseUrl}${sessionUrl}`);
    if (!response.ok()) throw new Error("Unable to read the local synthetic session during setup.");
    const snapshot = await response.json();
    const freeSeat = snapshot.tables.flatMap(table => table.state === "open" ? table.seats.filter(seat => seat.enabled && !seat.participant).map(seat => ({ tableId: table.id, seatNumber: seat.number })) : [])[0];
    if (!freeSeat || !snapshot.queue[0]) break;
    const seated = await post(`${sessionUrl}/commands`, { command: "seat_next", expectedRevision: revision, ...freeSeat }, `sandbox-seat-${index + 1}-${Date.now()}`);
    revision = seated.revision;
  }
  if (integratedStaffMode) {
    const currentResponse = await page.request.get(`${baseUrl}${sessionUrl}`);
    if (!currentResponse.ok()) throw new Error("Unable to read the synthetic session before granting local staff roles.");
    const current = await currentResponse.json();
    const grants = [
      { actor: staffActors[0], capability: "front_desk", tableId: null },
      { actor: staffActors[1], capability: "pit_boss", tableId: null },
      { actor: staffActors[2], capability: "dealer_view", tableId: current.tables[0].id },
    ];
    for (const [index, grant] of grants.entries()) {
      const response = await page.request.post(`${baseUrl}/api/admin/floor-control/shadow/staff-grants`, {
        headers: { "content-type": "application/json", "idempotency-key": `local-integrated-grant-${index}-${Date.now()}` },
        data: { sessionId: session.sessionId, expectedRevision: revision, targetActorId: grant.actor.id, capability: grant.capability, tableId: grant.tableId, grantId: randomUUID(), expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString() },
      });
      const result = await response.json();
      if (!response.ok()) throw new Error(`Unable to create local ${grant.capability} access: ${result.error ?? response.status()}`);
      revision = result.revision;
    }

    // Build an audited 45-player, current-rules PKO history through the real
    // authenticated route. It is isolated to this disposable Shadow session.
    const pitBossContext = await browser.newContext();
    await addActorCookie(pitBossContext, staffActors[1].id);
    const pitBossPage = await pitBossContext.newPage();
    const pkoUrl = `${baseUrl}/api/admin/floor-control/shadow/staff/sessions/${session.sessionId}/pko`;
    const pkoRead = await pitBossPage.request.get(pkoUrl);
    if (!pkoRead.ok()) throw new Error(`Unable to load synthetic PKO demo ledger: ${pkoRead.status()}`);
    const pkoLedger = await pkoRead.json();
    const arrivedPeople = current.participants.filter(person => person.arrivedAt);
    if (arrivedPeople.length !== 45) throw new Error(`Expected 45 arrived synthetic players, found ${arrivedPeople.length}.`);
    let pkoRevision = pkoLedger.revision;
    const entries = [];
    async function recordPko(event, key) {
      const response = await pitBossPage.request.post(pkoUrl, {
        headers: { "content-type": "application/json", "idempotency-key": key },
        data: { expectedRevision: pkoRevision, event },
      });
      const data = await response.json();
      if (!response.ok()) throw new Error(`Synthetic PKO event rejected (${response.status()}): ${data.error ?? "unknown error"}`);
      pkoRevision = data.revision;
      return data;
    }
    const startingBounty = pkoLedger.startingBounty;
    for (const [index, person] of arrivedPeople.entries()) {
      const entryId = randomUUID();
      entries.push(entryId);
      await recordPko({ eventId: randomUUID(), kind: "entry", entryId, playerId: person.id, startingBounty }, `local-pko-demo-entry-${index + 1}-${Date.now()}`);
    }
    for (let index = 1; index < entries.length; index += 1) {
      await recordPko({ eventId: randomUUID(), kind: "knockout", eliminatedEntryId: entries[index], shares: [{ recipientEntryId: entries[0], points: startingBounty }] }, `local-pko-demo-ko-${index}-${Date.now()}`);
    }
    const settlement = await recordPko({ eventId: randomUUID(), kind: "finish", winnerEntryId: entries[0] }, `local-pko-demo-finish-${Date.now()}`);
    if (!settlement.snapshot.finished || settlement.snapshot.outstandingBounty !== 0 || settlement.snapshot.totalBountyCreated !== 45 * startingBounty) {
      throw new Error("Synthetic PKO demo failed its conservation check.");
    }
    await pitBossContext.close();
    console.log(`Synthetic PKO demo: 45 entries × ${startingBounty}; winner settled ${settlement.snapshot.distributedRatingPoints} points.`);
  }
  await page.goto(`${baseUrl}/admin/floor-control/shadow`);
  await page.locator("#shadow-session").selectOption(session.sessionId);
  await page.getByRole("heading", { name: /Карта зала · 5 столов/ }).waitFor({ state: "visible", timeout: 30_000 });
  if (printAgentToken) {
    await page.getByText("Агент доступен · симуляция", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
    await page.getByRole("button", { name: "Создать тестовый билет" }).click();
    const testTicket = page.locator("li").filter({ hasText: "СИНТЕТИЧЕСКИЙ ИГРОК" }).first();
    await testTicket.getByRole("button", { name: "Просмотр" }).waitFor({ state: "visible", timeout: 10_000 });
    await testTicket.getByRole("button", { name: "Просмотр" }).click();
    await page.getByRole("button", { name: "Отправить в симуляцию" }).click();
    await page.getByText("Симуляция · не печатался", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  }
  const screenshotDirectory = `${process.cwd()}/artifacts/floor-shadow-sandbox`;
  await (await import("node:fs/promises")).mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({ path: `${screenshotDirectory}/floor-shadow-1440x1000.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${screenshotDirectory}/floor-shadow-390x844.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log(`Authenticated synthetic sandbox: ${baseUrl}/admin/floor-control/shadow`);
  if (integratedStaffMode) {
    const staffRoutes = [
      { actor: staffActors[0], route: "/admin/floor-control/shadow/staff", name: "Front Desk" },
      { actor: staffActors[1], route: "/admin/floor-control/shadow/staff", name: "Pit Boss" },
      { actor: staffActors[2], route: "/dealer/shadow-floor", name: "Dealer" },
    ];
    for (const staff of staffRoutes) {
      const staffContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      await addActorCookie(staffContext, staff.actor.id);
      const staffPage = await staffContext.newPage();
      await staffPage.goto(`${baseUrl}${staff.route}`);
      await staffPage.waitForLoadState("domcontentloaded");
      if (staff.name === "Dealer") await staffPage.getByRole("heading", { name: "Дилер · назначенный стол" }).waitFor({ state: "visible", timeout: 30_000 });
      else await staffPage.getByRole("heading", { name: "Front Desk / Pit Boss" }).waitFor({ state: "visible", timeout: 30_000 });
      if (staff.name === "Dealer") {
        try {
          await staffPage.locator("main section h2").waitFor({ state: "visible", timeout: 30_000 });
        } catch {
          const error = await staffPage.getByRole("alert").textContent().catch(() => "назначенный стол не загрузился");
          throw new Error(`Dealer sandbox did not load its scoped table: ${error}`);
        }
      } else {
        await staffPage.getByText("TEST Player 001", { exact: true }).first().waitFor({ state: "visible", timeout: 30_000 });
        if (staff.name === "Pit Boss") await staffPage.getByRole("region", { name: "Синтетический журнал PKO" }).waitFor({ state: "visible" });
      }
      const screenshotName = staff.name.toLowerCase().replaceAll(" ", "-");
      await staffPage.screenshot({ path: `${screenshotDirectory}/floor-shadow-${screenshotName}-1440x1000.png`, fullPage: true });
      await staffPage.setViewportSize({ width: 390, height: 844 });
      await staffPage.screenshot({ path: `${screenshotDirectory}/floor-shadow-${screenshotName}-390x844.png`, fullPage: true });
      console.log(`${staff.name} session: ${baseUrl}${staff.route} (synthetic identity ${staff.actor.displayName})`);
    }
    console.log("Separate signed browser contexts are open for Super Admin, Front Desk, Pit Boss and Dealer. Close Chromium to stop the sandbox.");
  }
  console.log(`Session: ${session.sessionId} (45 synthetic players; 40 seated, remaining FIFO queue)`);
  console.log(`Screenshots saved under ${screenshotDirectory}`);
  console.log("Close the Chromium window to stop the local server.");
  await new Promise(resolve => browser.on("disconnected", resolve));
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (server && server.exitCode === null) server.kill("SIGTERM");
  if (printAgent && printAgent.exitCode === null) {
    printAgent.kill("SIGTERM");
    await Promise.race([new Promise(resolve => printAgent.once("exit", resolve)), new Promise(resolve => setTimeout(resolve, 2000))]);
    if (printAgent.exitCode === null) printAgent.kill("SIGKILL");
  }
  if (printAgentStateDir) await rm(printAgentStateDir, { recursive: true, force: true });
  await sql.end();
}
