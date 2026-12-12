import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { chromium } from "@playwright/test";

function readLocalEnv() {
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
if (!Number.isInteger(sandboxPort) || sandboxPort < 1024 || sandboxPort > 65535) throw new Error("FLOOR_SHADOW_SANDBOX_PORT must be a local TCP port from 1024 through 65535.");
const parsedUrl = new URL(databaseUrl);
if (!new Set(["localhost", "127.0.0.1", "::1", "[::1]"]).has(parsedUrl.hostname) || !/(dev|test|sandbox)/i.test(parsedUrl.pathname)) {
  throw new Error("Safety stop: DATABASE_URL must target a loopback host and a database name containing dev, test, or sandbox.");
}

const sql = postgres(databaseUrl, { max: 1 });
const actorId = randomUUID();
const sessionSecret = randomBytes(32).toString("hex");
let server;
let browser;
try {
  const [schema] = await sql`SELECT to_regclass('public.floor_shadow_sessions') AS sessions`;
  if (!schema?.sessions) throw new Error("Shadow schema is missing. Apply the repository migrations to this disposable local DB first.");
  await sql`INSERT INTO players (id, display_name, role) VALUES (${actorId}, 'SYNTHETIC FLOOR ADMIN', 'admin') ON CONFLICT (id) DO NOTHING`;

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

  browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const signature = createHmac("sha256", sessionSecret).update(actorId).digest("hex");
  await context.addCookies([{ name: "reraise_session", value: `${actorId}.${signature}`, url: baseUrl, httpOnly: true, secure: false, sameSite: "Lax" }]);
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
  await page.goto(`${baseUrl}/admin/floor-control/shadow`);
  await page.locator("#shadow-session").selectOption(session.sessionId);
  await page.getByRole("heading", { name: /Карта зала · 5 столов/ }).waitFor({ state: "visible", timeout: 30_000 });
  const screenshotDirectory = `${process.cwd()}/artifacts/floor-shadow-sandbox`;
  await (await import("node:fs/promises")).mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({ path: `${screenshotDirectory}/floor-shadow-1440x1000.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${screenshotDirectory}/floor-shadow-390x844.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log(`Authenticated synthetic sandbox: ${baseUrl}/admin/floor-control/shadow`);
  console.log(`Session: ${session.sessionId} (45 synthetic players; 40 seated, remaining FIFO queue)`);
  console.log(`Screenshots saved under ${screenshotDirectory}`);
  console.log("Close the Chromium window to stop the local server.");
  await new Promise(resolve => browser.on("disconnected", resolve));
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (server && server.exitCode === null) server.kill("SIGTERM");
  await sql.end();
}
