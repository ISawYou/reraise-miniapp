"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type TicketKind = "seat" | "waitlist";
type Ticket = { tournamentName: string; nickname: string; ticketNumber: string; startingStack: number; kind: TicketKind; tableNumber?: number; seatNumber?: number; queueNumber?: number };
type PrintJob = { id: string; kind: TicketKind; ticket: Ticket; text: string; status: string; message?: string; parentId?: string; createdAt: string; template?: { widthMm: number; heightMm: number } };
type Snapshot = {
  session: { id: string; status: string; revision: number };
  tables: Array<{ id: string; tableNumber: number }>;
  participants: Array<{ id: string; number: number; name: string; state: string; tableId: string | null; seatNumber: number | null; queueNumber: number | null }>;
  events: Array<{ sequence: number; command: string; payload: Record<string, unknown> }>;
};
type AgentState = { available: boolean; paired: boolean; mode?: string; error?: string; printers: Array<{ name: string; status: string }>; jobs: PrintJob[]; template: { widthMm: number; heightMm: number } };

const AGENT = "http://127.0.0.1:3917";
const TOKEN_KEY = "reraise.floor.print.agent.token.v1";
const STORE_KEY = "reraise.floor.print.agent.outbox.v1";
const initialAgent: AgentState = { available: false, paired: false, printers: [], jobs: [], template: { widthMm: 80, heightMm: 112 } };

function escapeHtml(value: string) { return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]!); }
function idFor(sessionId: string, sequence: number, kind: TicketKind) { return `shadow:${sessionId}:event:${sequence}:${kind}`; }
function makeTicket(snapshot: Snapshot, event: Snapshot["events"][number], kind: TicketKind): Ticket | null {
  const payload = event.payload;
  const result = payload.result && typeof payload.result === "object" ? payload.result as Record<string, unknown> : {};
  const participantId = String(result.participantId ?? payload.participantId ?? "");
  const participant = snapshot.participants.find(p => p.id === participantId);
  if (!participant) return null;
  const ticket: Ticket = { tournamentName: "Тестовый турнир · SHADOW", nickname: participant.name, ticketNumber: `${kind === "seat" ? "S" : "Q"}-${String(participant.number).padStart(4, "0")}`, startingStack: 50000, kind };
  if (kind === "waitlist") {
    const queueNumber = Number(result.queueNumber ?? participant.queueNumber);
    if (!Number.isInteger(queueNumber) || queueNumber < 1) return null;
    ticket.queueNumber = queueNumber;
  } else {
    const tableId = String(result.tableId ?? payload.tableId ?? participant.tableId ?? "");
    const tableNumber = snapshot.tables.find(table => table.id === tableId)?.tableNumber;
    const seatNumber = Number(result.seatNumber ?? payload.seatNumber ?? participant.seatNumber);
    if (!tableNumber || !Number.isInteger(seatNumber) || seatNumber < 1) return null;
    ticket.tableNumber = tableNumber; ticket.seatNumber = seatNumber;
  }
  return ticket;
}
function templateHtml(ticket: Ticket, width: number, height: number) {
  const place = ticket.kind === "seat" ? `Стол ${ticket.tableNumber} · место ${ticket.seatNumber}` : `Лист ожидания · № ${ticket.queueNumber}`;
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><style>@page{size:${width}mm ${height}mm;margin:0}*{box-sizing:border-box}html,body{background:#fff}body{margin:0;color:#10231b;font:11pt/1.35 Arial,sans-serif}.ticket{width:${width}mm;min-height:${height}mm;padding:5mm 4mm;border-top:4px solid #c7973d}.brand{text-align:center;color:#0b3525;font-weight:900;letter-spacing:.18em;font-size:15pt}.test{text-align:center;margin:3mm 0;padding:1mm;border:1px solid #b7791f;font-weight:700;font-size:8pt}.name{text-align:center;font-size:17pt;font-weight:800;overflow-wrap:anywhere;margin:5mm 0}.line{padding:2mm 0;border-top:1px solid #d6d3c8}.label{color:#5d645e;font-size:8pt}.value{font-weight:800;font-size:12pt}.fine{text-align:center;margin-top:5mm;font-size:8pt;color:#66716b}</style><main class="ticket"><header class="brand">RERAISE</header><div class="test">СИНТЕТИЧЕСКИЙ БИЛЕТ · НЕ ДЕЙСТВИТЕЛЕН</div><div class="line"><div class="label">ТУРНИР</div><div class="value">${escapeHtml(ticket.tournamentName)}</div></div><div class="name">${escapeHtml(ticket.nickname)}</div><div class="line"><div class="value">${escapeHtml(place)}</div></div><div class="line"><div class="label">БИЛЕТ</div><div class="value">${escapeHtml(ticket.ticketNumber)}</div></div><div class="line"><div class="label">СТАРТОВЫЙ СТЕК</div><div class="value">${ticket.startingStack.toLocaleString("ru-RU")}</div></div><div class="fine">Только для локальной учебной сессии · физическая печать не подтверждена</div></main></html>`;
}

export function ShadowPrintAgentPanel({ snapshot }: { snapshot: Snapshot }) {
  const [agent, setAgent] = useState(initialAgent);
  const [pairCode, setPairCode] = useState("");
  const [printer, setPrinter] = useState("");
  const [widthMm, setWidthMm] = useState(80);
  const [heightMm, setHeightMm] = useState(112);
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<PrintJob | null>(null);
  const [outboxVersion, setOutboxVersion] = useState(0);
  const scanKey = useRef("");
  const flushing = useRef(false);
  const printerRef = useRef("");
  const dimensionsRef = useRef("80x112");
  const token = typeof window === "undefined" ? "" : window.localStorage.getItem(TOKEN_KEY) || "";
  const latest = useMemo(() => agent.jobs.slice().reverse(), [agent.jobs]);

  function outbox(): { cursors: Record<string, number>; pending: Array<{ id: string; kind: TicketKind; ticket: Ticket }> } {
    try { const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); return { cursors: parsed.cursors || {}, pending: parsed.pending || [] }; } catch { return { cursors: {}, pending: [] }; }
  }
  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("content-type", "application/json");
    if (token) headers.set("authorization", `Bearer ${token}`);
    const response = await fetch(`${AGENT}${path}`, { ...init, headers, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Локальный агент: HTTP ${response.status}`);
    return data;
  }, [token]);
  const poll = useCallback(async () => {
    try {
      const health = await fetch(`${AGENT}/health`, { cache: "no-store" });
      if (!health.ok) throw new Error("Агент недоступен");
      const h = await health.json();
      if (!h.paired || !token) { setAgent({ ...initialAgent, available: true, mode: h.mode }); return; }
      setAgent(current => ({ ...current, available: true, paired: true, mode: h.mode, error: undefined }));
      try {
        const [printers, jobs] = await Promise.all([api("/api/printers"), api("/api/jobs")]);
        setAgent({ available: true, paired: true, mode: jobs.mode, printers: printers.printers, jobs: jobs.jobs, template: jobs.template });
        const dimensionKey = `${jobs.template.widthMm}x${jobs.template.heightMm}`;
        if (dimensionsRef.current !== dimensionKey) { dimensionsRef.current = dimensionKey; setWidthMm(jobs.template.widthMm); setHeightMm(jobs.template.heightMm); }
        if (!printerRef.current && printers.printers[0]) { printerRef.current = printers.printers[0].name; setPrinter(printers.printers[0].name); }
      } catch (error) {
        setAgent(current => ({ ...current, available: true, paired: true, error: `Не удалось получить состояние принтера: ${error instanceof Error ? error.message : "ошибка"}` }));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Агент недоступен";
      setAgent(current => ({ ...current, available: false, error: message }));
    }
  }, [api, token]);

  useEffect(() => {
    const current = outbox();
    const latestSequence = snapshot.events.reduce((max, event) => Math.max(max, event.sequence), 0);
    const key = `${snapshot.session.id}:${snapshot.session.revision}:${latestSequence}`;
    if (scanKey.current === key) return;
    scanKey.current = key;
    const hasCursor = Object.prototype.hasOwnProperty.call(current.cursors, snapshot.session.id);
    if (!hasCursor) {
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...current, cursors: { ...current.cursors, [snapshot.session.id]: latestSequence } }));
      localStorage.setItem(`${STORE_KEY}:initialized:${snapshot.session.id}`, "1");
      return;
    }
    const cursor = current.cursors[snapshot.session.id] ?? 0;
    const events = snapshot.events.slice().sort((a, b) => a.sequence - b.sequence);
    if (cursor > 0 && events.length && events[0].sequence > cursor + 1) {
      setNotice("В истории сессии есть пропуск событий. Новые билеты приостановлены, чтобы не потерять ticket; проверьте журнал сессии.");
      return;
    }
    const additions: Array<{ id: string; kind: TicketKind; ticket: Ticket }> = [];
    let nextCursor = cursor;
    for (const event of events) {
      if (event.sequence <= cursor) continue;
      let kind: TicketKind | null = null;
      if (event.command === "participant_queued") kind = "waitlist";
      if (event.command === "participant_seated" || event.command === "queue_head_seated") kind = "seat";
      if (kind) {
        const ticket = makeTicket(snapshot, event, kind);
        if (ticket) additions.push({ id: idFor(snapshot.session.id, event.sequence, kind), kind, ticket });
      }
      nextCursor = Math.max(nextCursor, event.sequence);
    }
    const byId = new Map([...current.pending, ...additions].map(item => [item.id, item]));
    const next = { cursors: { ...current.cursors, [snapshot.session.id]: Math.max(nextCursor, latestSequence) }, pending: [...byId.values()] };
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
    setOutboxVersion(value => value + 1);
    if (additions.length) setNotice(`${additions.length} билет(а) создано автоматически; печать требует отдельного действия.`);
  }, [snapshot]);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => window.clearInterval(timer);
  }, [poll]);

  useEffect(() => {
    if (!agent.paired || !agent.available || flushing.current) return;
    const pending = outbox().pending;
    if (!pending.length) return;
    flushing.current = true;
    void (async () => {
      const remaining = [...pending];
      for (const item of pending) {
        try {
          await api("/api/jobs", { method: "POST", body: JSON.stringify(item) });
          const index = remaining.findIndex(entry => entry.id === item.id);
          if (index >= 0) remaining.splice(index, 1);
          const stored = outbox(); localStorage.setItem(STORE_KEY, JSON.stringify({ ...stored, pending: remaining }));
        } catch { break; }
      }
      await poll(); flushing.current = false;
    })();
  }, [agent.available, agent.paired, agent.jobs.length, api, poll, outboxVersion]);

  async function pair() {
    try {
      const data = await api("/api/pair", { method: "POST", body: JSON.stringify({ code: pairCode.trim() }) });
      localStorage.setItem(TOKEN_KEY, data.token); setPairCode(""); setNotice("Локальный агент подключён на этом браузере."); await poll();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось подключить агента"); }
  }
  async function submitJob(job: PrintJob) {
    try { const data = await api(`/api/jobs/${encodeURIComponent(job.id)}/print?printer=${encodeURIComponent(printer)}`, { method: "POST" }); setNotice(data.job.message || data.job.status); setSelected(null); await poll(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось отправить билет"); await poll(); }
  }
  async function reprint(job: PrintJob) {
    if (!window.confirm("Возможен дубликат: предыдущий вывод мог физически напечататься. Создать отдельное задание повторной печати?")) return;
    try { await api(`/api/jobs/${encodeURIComponent(job.id)}/reprint`, { method: "POST", body: JSON.stringify({ confirmDuplicatePossible: true }) }); setNotice("Создано отдельное задание повторной печати."); await poll(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось создать reprint"); }
  }
  async function saveTemplate() {
    try { await api("/api/template", { method: "POST", body: JSON.stringify({ widthMm, heightMm }) }); dimensionsRef.current = `${widthMm}x${heightMm}`; setNotice("Размер билета сохранён для новых заданий."); await poll(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Размеры не сохранены"); }
  }
  async function createTestTicket() {
    try { await api("/api/test-ticket", { method: "POST", body: "{}" }); setNotice("Создан синтетический тестовый билет. Проверьте предпросмотр перед отправкой."); await poll(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Тестовый билет не создан"); }
  }
  async function unpair() {
    try { await api("/api/unpair", { method: "POST" }); localStorage.removeItem(TOKEN_KEY); setNotice("Браузер отключён. Новый одноразовый код показан в окне агента."); await poll(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось отключить браузер"); }
  }
  const previewWidth = selected?.template?.widthMm ?? widthMm;
  const previewHeight = selected?.template?.heightMm ?? heightMm;
  const preview = selected ? templateHtml(selected.ticket, previewWidth, previewHeight) : "";

  return <section aria-label="Тестовая печать билетов" className="space-y-3 rounded-xl border border-amber-500/30 bg-zinc-950 p-3">
    <header className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">Билеты · локальный агент</h2><p className="text-xs text-zinc-400">Только синтетические данные · печать не влияет на посадку</p></div><div className={`rounded px-2 py-1 text-xs ${agent.available ? "bg-emerald-950 text-emerald-200" : "bg-red-950 text-red-200"}`}>{agent.available ? `Агент доступен · ${agent.mode === "spooler" ? "системная печать" : "симуляция"}` : "Агент не подключён"}</div></header>
    {!agent.paired ? <div style={{ display: "flex", flexWrap: "wrap", minWidth: 0 }} className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="floor-print-pair-code">Код подключения агента</label><input id="floor-print-pair-code" value={pairCode} onChange={event => setPairCode(event.target.value)} placeholder="Код с экрана локального агента" style={{ minWidth: 0, flex: "1 1 200px" }} className="min-h-10 min-w-0 flex-1 rounded bg-zinc-800 px-3"/><button disabled={!agent.available || !pairCode.trim()} onClick={() => void pair()} className="min-h-10 rounded bg-amber-400 px-3 font-semibold text-black disabled:opacity-40">Подключить</button></div> : <>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_100px_100px_auto]"><label className="text-xs text-zinc-300">Принтер<select aria-label="Принтер" value={printer} onChange={event => { printerRef.current = event.target.value; setPrinter(event.target.value); }} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2">{agent.printers.map(item => <option key={item.name} value={item.name}>{item.name} · {item.status === "ready" ? "готов" : item.status === "paper_out" ? "нет бумаги" : "не подключён"}</option>)}</select></label><label className="text-xs text-zinc-300">Ширина, мм<input type="number" min="30" max="120" value={widthMm} onChange={event => setWidthMm(Number(event.target.value))} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"/></label><label className="text-xs text-zinc-300">Высота, мм<input type="number" min="40" max="300" value={heightMm} onChange={event => setHeightMm(Number(event.target.value))} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"/></label><button onClick={() => void saveTemplate()} className="mt-5 min-h-10 rounded border border-white/20 px-3">Размер</button></div>
      <div className="flex flex-wrap items-end gap-2"><button disabled={!agent.paired} onClick={() => void createTestTicket()} className="min-h-10 rounded border border-amber-500/60 px-3">Создать тестовый билет</button><button disabled={!agent.paired} onClick={() => void unpair()} className="min-h-10 rounded border border-white/20 px-3">Отключить браузер</button><span className="text-xs text-zinc-400">Готовность spooler: {agent.printers.find(item => item.name === printer)?.status ?? "принтер не выбран"}. «Передано spooler» не означает подтверждённую физическую печать.</span></div>
    </>}
    {notice && <p role="status" className="rounded border border-white/10 bg-zinc-900 p-2 text-sm">{notice}</p>}
    {agent.error && <p role="status" className="text-sm text-red-200">{agent.error}; созданные билеты остаются в браузерной очереди до подключения агента.</p>}
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(260px,360px)]"><ol className="max-h-64 space-y-2 overflow-y-auto">{latest.map(job => <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-zinc-900 p-2 text-sm"><div><b>{job.kind === "seat" ? `Стол ${job.ticket.tableNumber} · место ${job.ticket.seatNumber}` : `Очередь № ${job.ticket.queueNumber}`}</b><div>{job.ticket.nickname} · {job.ticket.ticketNumber}</div><div className="text-xs text-zinc-400">{job.status === "queued" ? "Ожидает печати" : job.status === "simulated" ? "Симуляция · не печатался" : job.status === "spooler_submitted" ? "Передано системной печати · не подтверждено физически" : job.status === "uncertain" ? "Результат неизвестен · проверьте принтер" : job.status === "blocked_printer" ? job.message || "Принтер недоступен" : job.message || job.status}</div></div><div className="flex flex-wrap gap-2"><button onClick={() => setSelected(job)} className="min-h-9 rounded border border-white/20 px-2">Просмотр</button>{job.status === "queued" || job.status === "failed_safe_retry" || job.status === "blocked_printer" ? <button disabled={!agent.paired || !printer} onClick={() => void submitJob(job)} className="min-h-9 rounded bg-emerald-800 px-2 disabled:opacity-40">Печать</button> : null}{job.status === "uncertain" && <button onClick={() => void reprint(job)} className="min-h-9 rounded bg-amber-600 px-2">Повторить печать…</button>}{["simulated", "spooler_submitted", "physical_confirmed", "operator_resolved_no_reprint"].includes(job.status) && <button onClick={() => void reprint(job)} className="min-h-9 rounded bg-amber-600 px-2">Пере-печатать…</button>}{job.status === "spooler_submitted" && <button onClick={async () => { await api(`/api/jobs/${encodeURIComponent(job.id)}/confirm-physical`, { method: "POST" }); setNotice("Физическую печать отметил оператор после проверки билета."); await poll(); }} className="min-h-9 rounded border border-emerald-700 px-2">Подтвердить отпечаток</button>}{job.status === "uncertain" && <button onClick={async () => { await api(`/api/jobs/${encodeURIComponent(job.id)}/resolve-no-reprint`, { method: "POST" }); setNotice("Задание закрыто без повторной печати."); await poll(); }} className="min-h-9 rounded border border-white/20 px-2">Дубль не нужен</button>}</div></li>)}</ol>
      {selected && <div className="space-y-2 rounded border border-white/10 p-2"><div className="flex items-center justify-between text-sm font-semibold"><span>Предпросмотр · {previewWidth}×{previewHeight} мм</span><button aria-label="Закрыть предпросмотр" onClick={() => setSelected(null)}>×</button></div><iframe title="Предпросмотр синтетического билета" sandbox="" srcDoc={preview} style={{ aspectRatio: `${previewWidth} / ${previewHeight}`, minHeight: 280, maxHeight: 520 }} className="w-full bg-white"/><button disabled={!agent.paired || !printer} onClick={() => void submitJob(selected)} className="min-h-10 w-full rounded bg-emerald-800">Отправить в {agent.mode === "spooler" ? "системную печать" : "симуляцию"}</button></div>}</div>
    <p className="text-xs text-zinc-500">Стабильный ID: событие Shadow-сессии. Пересадка и обновление страницы не создают повторный билет. Reprint всегда отдельное задание с подтверждением риска дубликата.</p>
  </section>;
}
