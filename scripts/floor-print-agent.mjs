#!/usr/bin/env node
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile, chmod } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { formatFloorTicket } from "../lib/floor-print-ticket.mjs";

const VERSION = 2;
const ALLOWED_ORIGINS = new Set(["http://127.0.0.1:3031", "http://localhost:3031", "http://127.0.0.1:3032", "http://localhost:3032", "http://127.0.0.1:4179", "http://127.0.0.1:4181"]);
const DEFAULT_STATE_DIR = path.join(os.homedir(), ".reraise-floor-print-agent");

const initialState = () => ({ version: VERSION, token: null, jobs: [], template: { widthMm: 80, heightMm: 112 } });

export function makeStableJobId({ sessionId, eventSequence, kind }) {
  if (!sessionId || !Number.isInteger(eventSequence) || eventSequence < 1 || !["waitlist", "seat"].includes(kind)) throw new Error("Некорректная идентичность печатного задания");
  return `shadow:${sessionId}:event:${eventSequence}:${kind}`;
}

export const makeTicketText = formatFloorTicket;

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function isLoopback(address = "") {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

async function run(command, args, { input, timeoutMs = 12_000, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], windowsHide: true, ...(env ? { env: { ...process.env, ...env } } : {}) });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => { child.kill(); reject(Object.assign(new Error("Истёк срок ответа системной печати"), { uncertain: true })); }, timeoutMs);
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => { clearTimeout(timer); if (code === 0) resolve({ stdout, stderr }); else reject(Object.assign(new Error((stderr || stdout || `Код ${code}`).trim()), { exitCode: code })); });
    if (input !== undefined) { child.stdin.end(input, "utf8"); }
  });
}

export function createSystemPrinterAdapter({ platform = process.platform, runCommand = run } = {}) {
  return {
    async list() {
      if (platform === "win32") {
        const script = "Get-Printer | Select-Object Name,PrinterStatus,WorkOffline | ConvertTo-Json -Compress";
        const { stdout } = await runCommand("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
        const raw = JSON.parse(stdout || "[]");
        const printers = Array.isArray(raw) ? raw : raw ? [raw] : [];
        return printers.map(p => ({ name: p.Name, status: p.WorkOffline ? "disconnected" : p.PrinterStatus === 4 ? "paper_out" : "ready" }));
      }
      const { stdout } = await runCommand("lpstat", ["-p"]);
      const base = stdout.split(/\r?\n/).flatMap(line => {
        const match = line.match(/^printer (.+?) is (.+?)(?:\.|$)/i);
        return match ? [{ name: match[1], status: /disabled|not responding/i.test(match[2]) ? "disconnected" : /paper|media/i.test(match[2]) ? "paper_out" : "ready" }] : [];
      });
      return Promise.all(base.map(async printer => {
        if (printer.status !== "ready") return printer;
        try {
          const { stdout: detail } = await runCommand("lpstat", ["-l", "-p", printer.name]);
          if (/paper out|out of paper|media empty|no paper/i.test(detail)) return { ...printer, status: "paper_out" };
          if (/disabled|not responding|offline/i.test(detail)) return { ...printer, status: "disconnected" };
        } catch { return { ...printer, status: "disconnected" }; }
        return printer;
      }));
    },
    async submit({ printer, text, template }) {
      if (platform === "win32") {
        const script = [
          "$ErrorActionPreference='Stop';",
          "Add-Type -AssemblyName System.Drawing;",
          "$text=[Console]::In.ReadToEnd();",
          "$doc=New-Object System.Drawing.Printing.PrintDocument;",
          "$doc.PrinterSettings.PrinterName=$env:FLOOR_PRINT_PRINTER;",
          "if (-not $doc.PrinterSettings.IsValid) { throw 'Выбранный системный принтер недоступен' };",
          "$doc.DefaultPageSettings.Margins=New-Object System.Drawing.Printing.Margins(0,0,0,0);",
          "$w=[int][Math]::Round([double]$env:FLOOR_PRINT_WIDTH_MM*3.937); $h=[int][Math]::Round([double]$env:FLOOR_PRINT_HEIGHT_MM*3.937);",
          "$paper=New-Object System.Drawing.Printing.PaperSize('RERAISE',$w,$h); $doc.DefaultPageSettings.PaperSize=$paper;",
          "$doc.add_PrintPage({ param($sender,$e) $font=New-Object System.Drawing.Font('Consolas',9); $brush=[System.Drawing.Brushes]::Black; $rect=New-Object System.Drawing.RectangleF(12,12,$e.PageBounds.Width-24,$e.PageBounds.Height-24); $e.Graphics.DrawString($text,$font,$brush,$rect); $e.HasMorePages=$false });",
          "$doc.Print(); $doc.Dispose();",
        ].join(" ");
        await runCommand("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { input: text, env: { FLOOR_PRINT_PRINTER: printer, FLOOR_PRINT_WIDTH_MM: String(template.widthMm), FLOOR_PRINT_HEIGHT_MM: String(template.heightMm) } });
        return { mode: "spooler_submitted", details: "Передано системному spooler Windows; физическая печать не подтверждена" };
      }
      const printerArg = printer;
      await runCommand("lp", ["-d", printerArg, "-o", `media=Custom.${template.widthMm}x${template.heightMm}mm`, "-o", "fit-to-page", "-t", "RERAISE synthetic ticket", "-"], { input: text });
      return { mode: "spooler_submitted", details: "Передано CUPS; физическая печать не подтверждена" };
    },
  };
}

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if (error?.code === "ENOENT") return fallback; throw error; }
}

export async function createPrintAgent({
  stateDir = process.env.FLOOR_PRINT_STATE_DIR || DEFAULT_STATE_DIR,
  mode = process.env.FLOOR_PRINT_MODE || "simulation",
  adapter = createSystemPrinterAdapter(),
  port = Number(process.env.FLOOR_PRINT_AGENT_PORT || 3917),
  pairingCode = randomBytes(4).toString("hex").toUpperCase(),
  onPairingCode = code => console.log(`Код подключения локального агента: ${code}`),
} = {}) {
  if (!new Set(["simulation", "spooler"]).has(mode)) throw new Error("FLOOR_PRINT_MODE должен быть simulation или spooler");
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  await chmod(stateDir, 0o700).catch(() => undefined);
  const lockDir = path.join(stateDir, "agent.lock");
  const instanceId = randomUUID();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await mkdir(lockDir, { mode: 0o700 });
      await writeFile(path.join(lockDir, "owner.json"), JSON.stringify({ pid: process.pid, instanceId, startedAt: new Date().toISOString() }), { mode: 0o600 });
      break;
    } catch (error) {
      if (error?.code !== "EEXIST" || attempt > 0) throw new Error("Папка агента уже используется другим процессом; остановите второй агент перед запуском");
      const owner = await readJson(path.join(lockDir, "owner.json"), null).catch(() => null);
      if (!owner || !Number.isInteger(owner.pid)) throw new Error("Найден повреждённый lock локального агента; проверьте процессы и вручную убедитесь, что агент не запущен");
      let alive = true;
      try { process.kill(owner.pid, 0); } catch (probe) { alive = probe?.code === "EPERM"; }
      if (alive) throw new Error("Локальный агент уже запущен (PID " + owner.pid + ")");
      const stale = `${lockDir}.stale-${randomUUID()}`;
      try { await rename(lockDir, stale); } catch { throw new Error("Не удалось безопасно освободить stale lock агента"); }
      await import("node:fs/promises").then(fs => fs.rm(stale, { recursive: true, force: true }));
    }
  }
  const stateFile = path.join(stateDir, "state.json");
  let state = await readJson(stateFile, initialState());
  state.jobs = Array.isArray(state.jobs) ? state.jobs : [];
  state.version = VERSION;
  state.instanceId = instanceId;
  if (state.token && !state.tokenExpiresAt) state.tokenExpiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  if (state.tokenExpiresAt && state.tokenExpiresAt <= Date.now()) { state.token = null; state.tokenExpiresAt = null; }
  let queue = Promise.resolve();
  let attempts = 0;
  let windowStart = Date.now();
  const inFlightJobs = new Set();
  const persist = () => {
    queue = queue.then(async () => {
      const tmp = `${stateFile}.${randomUUID()}.tmp`;
      await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
      await chmod(tmp, 0o600).catch(() => undefined);
      await rename(tmp, stateFile);
    });
    return queue;
  };
  let recoveredSubmitting = false;
  for (const job of state.jobs) if (job.status === "submitting") { job.status = "uncertain"; job.message = "Агент перезапустился во время передачи в spooler. Проверьте очередь принтера; автоматического повтора нет."; recoveredSubmitting = true; }
  if (recoveredSubmitting) await persist();
  onPairingCode(pairingCode);

  const send = (res, status, value, origin) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(origin && ALLOWED_ORIGINS.has(origin) ? { "access-control-allow-origin": origin, "vary": "Origin" } : {}) });
    res.end(JSON.stringify(value));
  };
  const body = req => new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => { raw += chunk; if (raw.length > 1_000_000) { reject(new Error("Слишком большой запрос")); req.destroy(); } });
    req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error("Некорректный JSON")); } });
  });
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (!isLoopback(req.socket.remoteAddress)) return send(res, 403, { error: "Агент принимает только локальные подключения" });
    if (origin && !ALLOWED_ORIGINS.has(origin)) return send(res, 403, { error: "Источник не разрешён" });
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...(origin ? { "access-control-allow-origin": origin, "vary": "Origin" } : {}), "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type,authorization", "access-control-max-age": "600" });
      return res.end();
    }
    const url = new URL(req.url || "/", "http://127.0.0.1");
    try {
      if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { available: true, version: VERSION, instanceId, paired: Boolean(state.token), mode, jobs: state.jobs.length }, origin);
      if (req.method === "POST" && url.pathname === "/api/pair") {
        if (Date.now() - windowStart > 60_000) { attempts = 0; windowStart = Date.now(); }
        if (++attempts > 8) return send(res, 429, { error: "Слишком много попыток подключения" }, origin);
        const input = await body(req);
        if (!safeEqual(input.code, pairingCode)) return send(res, 401, { error: "Неверный код подключения" }, origin);
        if (state.token) return send(res, 409, { error: "Агент уже подключён. Сначала выполните отключение" }, origin);
        state.token = randomBytes(32).toString("base64url");
        state.tokenExpiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
        pairingCode = randomBytes(4).toString("hex").toUpperCase();
        await persist();
        return send(res, 200, { token: state.token }, origin);
      }
      const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      if (state.tokenExpiresAt && state.tokenExpiresAt <= Date.now()) { state.token = null; state.tokenExpiresAt = null; await persist(); }
      if (!state.token || !safeEqual(token, state.token)) return send(res, 401, { error: "Срок подключения истёк или код агента изменился. Подключите браузер заново" }, origin);
      if (req.method === "POST" && url.pathname === "/api/unpair") { state.token = null; state.tokenExpiresAt = null; pairingCode = randomBytes(4).toString("hex").toUpperCase(); onPairingCode(pairingCode); await persist(); return send(res, 200, { unpaired: true }, origin); }
      if (req.method === "GET" && url.pathname === "/api/printers") {
        if (mode === "simulation") return send(res, 200, { printers: [{ name: "SIMULATED_PRINTER", status: "ready" }], mode }, origin);
        return send(res, 200, { printers: await adapter.list(), mode }, origin);
      }
      if (req.method === "GET" && url.pathname === "/api/jobs") return send(res, 200, { jobs: state.jobs.slice(-100), template: state.template, mode }, origin);
      if (req.method === "POST" && url.pathname === "/api/template") {
        const input = await body(req);
        if (!Number.isFinite(input.widthMm) || !Number.isFinite(input.heightMm) || input.widthMm < 30 || input.widthMm > 120 || input.heightMm < 40 || input.heightMm > 300) return send(res, 400, { error: "Размер билета должен быть: ширина 30–120 мм, высота 40–300 мм" }, origin);
        state.template = { widthMm: Math.round(input.widthMm), heightMm: Math.round(input.heightMm) };
        await persist(); return send(res, 200, { template: state.template }, origin);
      }
      if (req.method === "POST" && url.pathname === "/api/test-ticket") {
        const ticket = { tournamentName: "Тест принтера · SHADOW", nickname: "СИНТЕТИЧЕСКИЙ ИГРОК", ticketNumber: `TEST-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`, startingStack: 50000, kind: "seat", tableNumber: 3, seatNumber: 8 };
        const job = { id: `test:${randomUUID()}`, kind: "seat", ticket, payloadHash: JSON.stringify(ticket), text: makeTicketText(ticket), status: "queued", createdAt: new Date().toISOString(), template: state.template };
        state.jobs.push(job); await persist(); return send(res, 201, { job }, origin);
      }
      if (req.method === "POST" && url.pathname === "/api/jobs") {
        const input = await body(req);
        if (!/^[\w:.-]{8,180}$/.test(input.id || "") || !["waitlist", "seat"].includes(input.kind) || !input.ticket || typeof input.ticket !== "object") return send(res, 400, { error: "Некорректный тестовый билет" }, origin);
        const required = ["tournamentName", "nickname", "ticketNumber"];
        if (required.some(key => typeof input.ticket[key] !== "string" || input.ticket[key].length > 160) || !Number.isInteger(input.ticket.startingStack) || input.ticket.startingStack < 0 || (input.kind === "seat" && (!Number.isInteger(input.ticket.tableNumber) || !Number.isInteger(input.ticket.seatNumber))) || (input.kind === "waitlist" && !Number.isInteger(input.ticket.queueNumber))) return send(res, 400, { error: "Билет не прошёл проверку полей" }, origin);
        const existing = state.jobs.find(job => job.id === input.id);
        const payloadHash = JSON.stringify({ kind: input.kind, ticket: input.ticket });
        if (existing) return existing.payloadHash === payloadHash ? send(res, 200, { job: existing, duplicate: true }, origin) : send(res, 409, { error: "Идентификатор задания уже используется с другим содержимым" }, origin);
        const job = { id: input.id, kind: input.kind, ticket: input.ticket, payloadHash, text: makeTicketText(input.ticket), status: "queued", createdAt: new Date().toISOString(), template: state.template };
        state.jobs.push(job); await persist(); return send(res, 201, { job, duplicate: false }, origin);
      }
      const jobMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/(print|reprint|resolve-no-reprint|confirm-physical)$/);
      if (jobMatch && req.method === "POST") {
        const [, id, action] = jobMatch; const job = state.jobs.find(item => item.id === decodeURIComponent(id));
        if (!job) return send(res, 404, { error: "Задание не найдено" }, origin);
        if (action === "print") {
          const expectedInstanceId = url.searchParams.get("expectedInstanceId");
          if (expectedInstanceId && expectedInstanceId !== instanceId) return send(res, 409, { error: "Экземпляр агента изменился до отправки задания", job }, origin);
        }
        if (action === "confirm-physical") { if (job.status !== "spooler_submitted") return send(res, 409, { error: "Физически подтвердить можно только задание, принятое системным spooler" }, origin); job.status = "physical_confirmed"; job.physicalConfirmedAt = new Date().toISOString(); await persist(); return send(res, 200, { job }, origin); }
        if (action === "resolve-no-reprint") { if (job.status !== "uncertain") return send(res, 409, { error: "Разрешить без повтора можно только задание с неизвестным результатом" }, origin); job.status = "operator_resolved_no_reprint"; await persist(); return send(res, 200, { job }, origin); }
        if (action === "reprint") {
          if (!["uncertain", "spooler_submitted", "simulated", "physical_confirmed", "operator_resolved_no_reprint"].includes(job.status)) return send(res, 409, { error: "Повторная печать доступна только для уже отправленного, симулированного или неизвестного задания" }, origin);
          const input = await body(req);
          if (input.confirmDuplicatePossible !== true) return send(res, 400, { error: "Подтвердите возможность дубликата физического билета" }, origin);
          const existingCopy = state.jobs.find(item => item.parentId === job.id && ["queued", "submitting", "uncertain", "spooler_submitted"].includes(item.status));
          if (existingCopy) return send(res, 409, { error: "Для этого билета уже есть открытое задание повторной печати", job: existingCopy }, origin);
          const copy = { ...job, id: `${job.id}:reprint:${randomUUID()}`, parentId: job.id, status: "queued", createdAt: new Date().toISOString(), reprintAuthorizedAt: new Date().toISOString() };
          state.jobs.push(copy); await persist(); return send(res, 201, { job: copy }, origin);
        }
        if (!(action === "print")) return send(res, 404, { error: "Неизвестное действие" }, origin);
        if (!["queued", "failed_safe_retry", "blocked_printer"].includes(job.status)) return send(res, 409, { error: "Печать разрешена только для ожидающих или безопасно повторяемых заданий", job }, origin);
        if (inFlightJobs.has(job.id)) return send(res, 409, { error: "Для этого билета уже выполняется отправка" }, origin);
        inFlightJobs.add(job.id);
        let submitStarted = false;
        try {
          const printers = mode === "simulation" ? [{ name: "SIMULATED_PRINTER", status: "ready" }] : await adapter.list();
          const printer = printers.find(item => item.name === url.searchParams.get("printer"));
          if (!printer) { job.status = "blocked_printer"; job.message = "Принтер не найден или отключён"; await persist(); return send(res, 409, { error: job.message, job }, origin); }
          if (printer.status !== "ready") { job.status = "blocked_printer"; job.message = printer.status === "paper_out" ? "В принтере нет бумаги" : "Принтер отключён или недоступен"; await persist(); return send(res, 409, { error: job.message, job }, origin); }
          if (mode === "simulation") { job.status = "simulated"; job.printer = printer.name; job.submittedAt = new Date().toISOString(); job.message = "Симуляция: физической печати не было"; await persist(); return send(res, 200, { job }, origin); }
          job.status = "submitting"; job.printer = printer.name; job.submittedAt = new Date().toISOString(); await persist();
          submitStarted = true;
          const submitted = await adapter.submit({ printer: printer.name, text: job.text, template: job.template });
          job.status = submitted.mode; job.message = submitted.details; await persist(); return send(res, 200, { job }, origin);
        } catch (error) {
          job.status = submitStarted ? "uncertain" : "failed_safe_retry";
          job.message = submitStarted
            ? `Результат отправки в spooler неизвестен: ${error.message}. Проверьте очередь принтера; не запускайте повтор без явного reprint.`
            : `Не удалось передать задание spooler; запрос печати не запускался: ${error.message}. Можно проверить принтер и повторить.`;
          await persist(); return send(res, 502, { error: job.message, job }, origin);
        } finally { inFlightJobs.delete(job.id); }
      }
      send(res, 404, { error: "Неизвестный адрес локального агента" }, origin);
    } catch (error) {
      send(res, 400, { error: error instanceof Error ? error.message : "Ошибка локального агента" }, origin);
    }
  });
  server.listen(port, "127.0.0.1");
  try { await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); }); }
  catch (error) {
    const owner = await readJson(path.join(lockDir, "owner.json"), null).catch(() => null);
    if (owner?.instanceId === instanceId) await import("node:fs/promises").then(fs => fs.rm(lockDir, { recursive: true, force: true }));
    throw error;
  }
  let closed = false;
  return { server, port: server.address().port, mode, state, stateDir, instanceId, close: async () => {
    if (closed) return;
    closed = true;
    await new Promise(resolve => server.close(resolve));
    const owner = await readJson(path.join(lockDir, "owner.json"), null).catch(() => null);
    if (owner?.instanceId === instanceId) await import("node:fs/promises").then(fs => fs.rm(lockDir, { recursive: true, force: true }));
  } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const agent = await createPrintAgent();
    console.log(`Локальный агент печати слушает только 127.0.0.1:${agent.port} (${agent.mode})`);
    console.log("Закройте процесс Ctrl+C для остановки. Принтер сам по себе не означает физически подтверждённую печать.");
  } catch (error) { console.error(error); process.exitCode = 1; }
}
