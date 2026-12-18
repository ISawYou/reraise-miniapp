#!/usr/bin/env node
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile, chmod } from "node:fs/promises";
import { spawn } from "node:child_process";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { formatFloorTicket } from "../lib/floor-print-ticket.mjs";
import { floorTicketDataUrl, renderFloorTicketPng } from "../lib/floor-print-ticket-image.mjs";

const VERSION = 2;
const ALLOWED_ORIGINS = new Set(["https://re-raise.ru", "http://127.0.0.1:3031", "http://localhost:3031", "http://127.0.0.1:3032", "http://localhost:3032", "http://127.0.0.1:3034", "http://127.0.0.1:4179", "http://127.0.0.1:4181"]);
const DEFAULT_STATE_DIR = path.join(os.homedir(), ".reraise-floor-print-agent");

function isPrivateIPv4(host) {
  if (net.isIP(host) !== 4) return false;
  const [a, b] = host.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function resolveAllowedOrigins(value = process.env.FLOOR_PRINT_ALLOWED_ORIGINS) {
  const origins = new Set(ALLOWED_ORIGINS);
  for (const candidate of String(value ?? "").split(",").map(item => item.trim()).filter(Boolean)) {
    let parsed;
    try { parsed = new URL(candidate); } catch { throw new Error("Разрешённый print-agent origin должен быть точным URL"); }
    const safeHost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || isPrivateIPv4(parsed.hostname);
    if (parsed.protocol !== "http:" || !safeHost || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash || candidate !== parsed.origin) {
      throw new Error("Разрешены только точные HTTP origins localhost или частной IPv4-сети");
    }
    origins.add(parsed.origin);
  }
  return origins;
}

const initialState = () => {
  const mediaMode = process.env.FLOOR_PRINT_MEDIA_MODE === "continuous" ? "continuous" : "label";
  const defaultHeight = mediaMode === "continuous" ? 70 : 120;
  const widthMm = Number(process.env.FLOOR_PRINT_WIDTH_MM || 80);
  const heightMm = Number(process.env.FLOOR_PRINT_HEIGHT_MM || defaultHeight);
  const valid = mediaMode === "continuous"
    ? widthMm >= 30 && widthMm <= 81 && heightMm >= 60 && heightMm <= 80
    : widthMm >= 30 && widthMm <= 120 && heightMm >= 40 && heightMm <= 300;
  const template = valid ? { widthMm: Math.round(widthMm), heightMm: Math.round(heightMm), mediaMode } : { widthMm: 80, heightMm: 120, mediaMode: "label" };
  return { version: VERSION, token: null, jobs: [], template };
};

async function prepareJob(input, template) {
  const png = await renderFloorTicketPng(input.ticket, template);
  return {
    ...input,
    text: makeTicketText(input.ticket),
    pngBase64: png.toString("base64"),
    previewDataUrl: floorTicketDataUrl(png),
    status: "queued",
    createdAt: new Date().toISOString(),
    template: { ...template },
  };
}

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
    if (input !== undefined) { child.stdin.end(Buffer.isBuffer(input) ? input : String(input), Buffer.isBuffer(input) ? undefined : "utf8"); }
  });
}

export function createSystemPrinterAdapter({ platform = process.platform, runCommand = run } = {}) {
  return {
    async list() {
      if (platform === "win32") {
        const script = [
          "$ErrorActionPreference='Stop';",
          "$printers=@(); $usedGetPrinter=$false;",
          "if (Get-Command Get-Printer -ErrorAction SilentlyContinue) { try { $printers=@(Get-Printer -ErrorAction Stop); $usedGetPrinter=$true } catch { $printers=@() } };",
          "$cim=@(Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop);",
          "if (-not $usedGetPrinter -or $printers.Count -eq 0) { $printers=$cim };",
          "$result=@(foreach ($p in $printers) { $wmi=$cim | Where-Object { $_.Name -eq $p.Name } | Select-Object -First 1; [pscustomobject]@{ Name=$p.Name; PrinterStatus=$(if ($null -ne $wmi) { $wmi.PrinterStatus } else { $p.PrinterStatus }); ExtendedPrinterStatus=$wmi.ExtendedPrinterStatus; WorkOffline=$(if ($null -ne $p.WorkOffline) { $p.WorkOffline } else { $wmi.WorkOffline }); DetectedErrorState=$wmi.DetectedErrorState; ExtendedDetectedErrorState=$wmi.ExtendedDetectedErrorState } });",
          "ConvertTo-Json -InputObject $result -Compress -Depth 3",
        ].join(" ");
        const { stdout } = await runCommand("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
        const raw = JSON.parse(stdout || "[]");
        const printers = Array.isArray(raw) ? raw : raw ? [raw] : [];
        return printers.filter(p => typeof p.Name === "string" && p.Name.length > 0).map(p => ({ name: p.Name, status: classifyWindowsPrinter(p) }));
      }
      const { stdout } = await runCommand("lpstat", ["-p"]);
      const base = stdout.split(/\r?\n/).flatMap(line => {
        const english = line.match(/^printer (.+?) is (.+?)(?:\.|$)/i);
        const russian = line.match(/^принтер\s+(.+?)\s+(свободен|не отвечает|отключ[её]н|не подключ[её]н)(?:\.|$)/i);
        const match = english ?? russian;
        if (!match) return [];
        const state = match[2].toLowerCase();
        return [{ name: match[1], status: /disabled|not responding|offline|не отвечает|отключ|не подключ/i.test(state) ? "disconnected" : /paper|media|бумаг/i.test(state) ? "paper_out" : "ready" }];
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
    async submit({ printer, png, template }) {
      if (platform === "win32") {
        const script = [
          "$ErrorActionPreference='Stop';",
          "Add-Type -AssemblyName System.Drawing;",
          "$inputStream=[Console]::OpenStandardInput(); $memory=New-Object System.IO.MemoryStream; $inputStream.CopyTo($memory); $memory.Position=0;",
          "$image=[System.Drawing.Image]::FromStream($memory);",
          "$doc=New-Object System.Drawing.Printing.PrintDocument;",
          "$doc.PrinterSettings.PrinterName=$env:FLOOR_PRINT_PRINTER;",
          "if (-not $doc.PrinterSettings.IsValid) { throw 'Выбранный системный принтер недоступен' };",
          "$resolution=$doc.PrinterSettings.PrinterResolutions | Where-Object { $_.X -eq 203 -and $_.Y -eq 203 } | Select-Object -First 1;",
          "if (-not $resolution) { throw 'Драйвер принтера не предлагает разрешение 203×203 dpi' }; $doc.DefaultPageSettings.PrinterResolution=$resolution;",
          "$doc.DefaultPageSettings.Margins=New-Object System.Drawing.Printing.Margins(0,0,0,0);",
          "$w=[int][Math]::Round([double]$env:FLOOR_PRINT_WIDTH_MM*3.937); $h=[int][Math]::Round([double]$env:FLOOR_PRINT_HEIGHT_MM*3.937);",
          "$paper=New-Object System.Drawing.Printing.PaperSize('RERAISE',$w,$h); $doc.DefaultPageSettings.PaperSize=$paper;",
          "$doc.add_PrintPage({ param($sender,$e) $e.Graphics.DrawImage($image,0,0,$e.PageBounds.Width,$e.PageBounds.Height); $e.HasMorePages=$false });",
          "$doc.Print(); $doc.Dispose(); $image.Dispose(); $memory.Dispose();",
        ].join(" ");
        await runCommand("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { input: png, env: { FLOOR_PRINT_PRINTER: printer, FLOOR_PRINT_WIDTH_MM: String(template.widthMm), FLOOR_PRINT_HEIGHT_MM: String(template.heightMm) } });
        return { mode: "spooler_submitted", details: "Графический билет передан системному spooler Windows; физическая печать не подтверждена" };
      }
      const options = [
        "-d", printer,
        "-o", `media=Custom.${template.widthMm}x${template.heightMm}mm`,
        "-o", "Resolution=203dpi",
        "-o", "MediaMethod=Direct",
        "-o", `PaperType=${template.mediaMode === "continuous" ? "Continue" : "LabelGaps"}`,
        ...(template.mediaMode === "continuous" ? ["-o", "PrintSpeed=3", "-o", "Darkness=10"] : ["-o", "GapsHeight=3"]),
        "-o", "PostAction=TearOff",
        "-o", "copies=1",
        "-o", "fit-to-page",
        "-o", "document-format=image/png",
        "-t", "RERAISE synthetic ticket",
        "-",
      ];
      const { stdout } = await runCommand("lp", options, { input: png });
      const spoolerJobId = stdout.match(/request id is\s+([^\s(]+)/i)?.[1] ?? stdout.match(/(?:задание|запрос)\s+(?:печати\s+)?(?:создано|принято)\s*[:#]?\s*([^\s(]+)/i)?.[1] ?? null;
      return {
        mode: "spooler_submitted",
        ...(spoolerJobId ? { spoolerJobId } : {}),
        details: spoolerJobId
          ? `CUPS принял задание ${spoolerJobId}; подтверждение физического выхода не получено. Непрерывная лента: отрыв вручную.`
          : "CUPS принял задание, но его ID не распознан; физический выход не подтверждён. Непрерывная лента: отрыв вручную.",
      };
    },
  };
}

/** Win32_Printer.PrinterStatus=4 means Printing; no-paper is DetectedErrorState=4. */
export function classifyWindowsPrinter(printer) {
  const truthy = value => value === true || value === 1 || String(value).toLowerCase() === "true";
  const numeric = value => value === null || value === undefined || value === "" ? NaN : Number(value);
  const primary = numeric(printer.PrinterStatus);
  const extended = numeric(printer.ExtendedPrinterStatus);
  const detectedError = numeric(printer.DetectedErrorState);
  const extendedError = numeric(printer.ExtendedDetectedErrorState);
  const text = [printer.PrinterStatus, printer.ExtendedPrinterStatus, printer.Status].filter(value => value !== null && value !== undefined).join(" ").toLowerCase();
  if (truthy(printer.WorkOffline) || [6, 7].includes(primary) || [6, 7, 8, 9, 11].includes(extended) || /offline|stopped|paused|not available|unavailable|ошибк|отключ/.test(text)) return "disconnected";
  if ([4].includes(detectedError) || [4].includes(extendedError) || /no paper|paper out|нет бумаги/.test(text)) return "paper_out";
  if ([3, 4, 5, 10, 12, 13, 14, 15, 16, 17, 25].includes(primary) || [3, 4, 5, 10, 12, 13, 14, 15].includes(extended) || /normal|idle|printing|warming|busy|processing|waiting|initiali[sz]|power save|готов|печатает/.test(text)) return "ready";
  // Unknown driver states are deliberately not considered safe to print.
  return "disconnected";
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
  allowedOrigins = resolveAllowedOrigins(),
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
  if (!state.template || typeof state.template !== "object") state.template = initialState().template;
  if (state.template.mediaMode !== "continuous" && state.template.mediaMode !== "label") state.template.mediaMode = "label";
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
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(origin && allowedOrigins.has(origin) ? { "access-control-allow-origin": origin, "vary": "Origin" } : {}) });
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
    if (origin && !allowedOrigins.has(origin)) return send(res, 403, { error: "Источник не разрешён" });
    if (req.method === "OPTIONS") {
      const privateNetworkRequest = req.headers["access-control-request-private-network"] === "true";
      res.writeHead(204, { ...(origin ? { "access-control-allow-origin": origin, "vary": "Origin, Access-Control-Request-Private-Network" } : {}), ...(privateNetworkRequest ? { "access-control-allow-private-network": "true" } : {}), "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type,authorization", "access-control-max-age": "600" });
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
        // A fresh one-time code is also the recovery path after a browser loses its token.
        // Rotating the bearer invalidates every old browser while preserving jobs and template.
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
        const mediaMode = input.mediaMode === "continuous" ? "continuous" : input.mediaMode === "label" || input.mediaMode === undefined ? "label" : null;
        const maxWidth = mediaMode === "continuous" ? 81 : 120;
        const minHeight = mediaMode === "continuous" ? 60 : 40;
        const maxHeight = mediaMode === "continuous" ? 80 : 300;
        if (!mediaMode || !Number.isFinite(input.widthMm) || !Number.isFinite(input.heightMm) || input.widthMm < 30 || input.widthMm > maxWidth || input.heightMm < minHeight || input.heightMm > maxHeight) return send(res, 400, { error: mediaMode === "continuous" ? "Для непрерывной ленты задайте ширину до 81 мм и длину билета 60–80 мм" : "Размер этикетки должен быть: ширина 30–120 мм, высота 40–300 мм" }, origin);
        state.template = { widthMm: Math.round(input.widthMm), heightMm: Math.round(input.heightMm), mediaMode };
        await persist(); return send(res, 200, { template: state.template }, origin);
      }
      if (req.method === "POST" && url.pathname === "/api/test-ticket") {
        const ticket = { tournamentName: "Floor Control · PKO", nickname: "TEST Player 001", ticketNumber: "TEST-CONTINUOUS-001", startingStack: 50000, kind: "seat", tableNumber: 3, seatNumber: 8, testLabel: true, issuedAt: new Date().toISOString() };
        const job = await prepareJob({ id: `test:${randomUUID()}`, kind: "seat", ticket, payloadHash: JSON.stringify(ticket) }, state.template);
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
        const job = await prepareJob({ id: input.id, kind: input.kind, ticket: input.ticket, payloadHash }, state.template);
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
          const submitted = await adapter.submit({ printer: printer.name, text: job.text, png: Buffer.from(job.pngBase64, "base64"), template: job.template });
          job.status = submitted.mode;
          if (submitted.spoolerJobId) job.spoolerJobId = submitted.spoolerJobId;
          job.message = submitted.details;
          await persist(); return send(res, 200, { job }, origin);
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
