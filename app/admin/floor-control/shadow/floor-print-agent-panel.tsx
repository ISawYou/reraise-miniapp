"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatFloorTicket, ticketFromShadowEvent } from "../../../../lib/floor-print-ticket.mjs";

type TicketKind = "seat" | "waitlist";
type Ticket = { tournamentName: string; nickname: string; ticketNumber: string; startingStack: number; kind: TicketKind; tableNumber?: number; seatNumber?: number; queueNumber?: number };
type PrintJob = { id: string; kind: TicketKind; ticket: Ticket; text: string; status: string; message?: string; parentId?: string; createdAt: string; template?: { widthMm: number; heightMm: number } };
type Snapshot = {
  session: { id: string; status: string; revision: number };
  tables: Array<{ id: string; tableNumber: number }>;
  participants: Array<{ id: string; number: number; name: string; state: string; tableId: string | null; seatNumber: number | null; queueNumber: number | null }>;
  events: Array<{ sequence: number; command: string; payload: Record<string, unknown> }>;
};
type AgentState = { available: boolean; paired: boolean; mode?: string; instanceId?: string | null; error?: string; printers: Array<{ name: string; status: string }>; jobs: PrintJob[]; template: { widthMm: number; heightMm: number } };
type AutoCandidate = { generation: number; printer: string; instanceId: string };

const AGENT = "http://127.0.0.1:3917";
const TOKEN_KEY = "reraise.floor.print.agent.token.v1";
const STORE_KEY = "reraise.floor.print.agent.outbox.v1";
const initialAgent: AgentState = { available: false, paired: false, printers: [], jobs: [], template: { widthMm: 80, heightMm: 112 } };

function escapeHtml(value: string) { return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]!); }
function idFor(sessionId: string, sequence: number, kind: TicketKind) { return `shadow:${sessionId}:event:${sequence}:${kind}`; }
export function makeTicketFromEvent(event: Snapshot["events"][number], kind: TicketKind): Ticket | null {
  return ticketFromShadowEvent(event, kind);
}
function templateHtml(ticket: Ticket, width: number, height: number) {
  const escapedText = escapeHtml(formatFloorTicket(ticket));
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><style>@page{size:${width}mm ${height}mm;margin:0}*{box-sizing:border-box}html,body{margin:0;width:${width}mm;height:${height}mm;background:#fff;color:#10231b}pre{margin:0;padding:4mm;white-space:pre-wrap;overflow-wrap:anywhere;font:9pt/1.35 "Courier New",monospace}</style><pre>${escapedText}</pre></html>`;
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
  const [token, setToken] = useState("");
  const [autoPrint, setAutoPrint] = useState(false);
  const autoCandidates = useRef(new Map<string, AutoCandidate>());
  const scanKey = useRef("");
  const flushing = useRef(false);
  const printerRef = useRef("");
  const tokenRef = useRef("");
  const agentRef = useRef<AgentState>(agent);
  const agentInstanceRef = useRef<string | null>(null);
  const autoPrintRef = useRef(false);
  const autoGeneration = useRef(0);
  const pollSequence = useRef(0);
  const dimensionsRef = useRef("80x112");
  agentRef.current = agent;
  autoPrintRef.current = autoPrint;
  tokenRef.current = token;

  const clearAutomaticCandidates = useCallback(() => { autoGeneration.current += 1; autoCandidates.current.clear(); }, []);
  const isCandidateCurrent = useCallback((candidate: AutoCandidate) => {
    const currentAgent = agentRef.current;
    return autoPrintRef.current && Boolean(tokenRef.current) && candidate.generation === autoGeneration.current &&
      candidate.printer === printerRef.current && candidate.instanceId === agentInstanceRef.current &&
      currentAgent.available && currentAgent.paired && currentAgent.mode === "spooler" &&
      currentAgent.instanceId === candidate.instanceId && currentAgent.printers.some(item => item.name === candidate.printer && item.status === "ready");
  }, []);
  const updateAutoPrint = useCallback((enabled: boolean) => {
    autoPrintRef.current = enabled;
    if (!enabled) clearAutomaticCandidates();
    setAutoPrint(enabled);
  }, [clearAutomaticCandidates]);
  const selectPrinter = useCallback((name: string) => {
    if (printerRef.current !== name) clearAutomaticCandidates();
    printerRef.current = name;
    setPrinter(name);
  }, [clearAutomaticCandidates]);
  useEffect(() => { setToken(window.localStorage.getItem(TOKEN_KEY) || ""); }, []);
  const latest = useMemo(() => agent.jobs.slice().reverse(), [agent.jobs]);

  function outbox(): { cursors: Record<string, number>; pending: Array<{ id: string; kind: TicketKind; ticket: Ticket }> } {
    try { const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); return { cursors: parsed.cursors || {}, pending: parsed.pending || [] }; } catch { return { cursors: {}, pending: [] }; }
  }
  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("content-type", "application/json");
    if (tokenRef.current) headers.set("authorization", `Bearer ${tokenRef.current}`);
    const response = await fetch(`${AGENT}${path}`, { ...init, headers, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) { clearAutomaticCandidates(); tokenRef.current = ""; localStorage.removeItem(TOKEN_KEY); setToken(""); const next = { ...initialAgent, available: true, error: "Подключение устарело. Введите новый код локального агента." }; agentRef.current = next; setAgent(next); }
    if (!response.ok) throw new Error(data.error || `Локальный агент: HTTP ${response.status}`);
    return data;
  }, []);
  const poll = useCallback(async () => {
    const pollId = ++pollSequence.current;
    try {
      const healthResponse = await fetch(`${AGENT}/health`, { cache: "no-store" });
      if (!healthResponse.ok) throw new Error("Агент недоступен");
      const health = await healthResponse.json();
      if (pollId !== pollSequence.current) return;
      const currentToken = tokenRef.current;
      const nextInstanceId = typeof health.instanceId === "string" ? health.instanceId : null;
      if (agentInstanceRef.current && agentInstanceRef.current !== nextInstanceId) clearAutomaticCandidates();
      if (!health.available || !health.paired || !currentToken || !nextInstanceId) clearAutomaticCandidates();
      agentInstanceRef.current = nextInstanceId;

      if (!health.paired || !currentToken || !nextInstanceId) {
        if (currentToken) { tokenRef.current = ""; localStorage.removeItem(TOKEN_KEY); setToken(""); setNotice("Подключение устарело или агент перезапущен. Введите новый код агента."); }
        const next = { ...initialAgent, available: true, mode: health.mode, instanceId: nextInstanceId };
        agentRef.current = next;
        setAgent(next);
        return;
      }

      const interim = { ...agentRef.current, available: true, paired: true, mode: health.mode, instanceId: nextInstanceId, error: undefined };
      agentRef.current = interim;
      setAgent(interim);
      try {
        const [printers, jobs] = await Promise.all([api("/api/printers"), api("/api/jobs")]);
        if (pollId !== pollSequence.current || agentInstanceRef.current !== nextInstanceId) return;
        const selected = printerRef.current || printers.printers[0]?.name || "";
        if (printerRef.current && !printers.printers.some((item: { name: string; status: string }) => item.name === printerRef.current && item.status === "ready")) clearAutomaticCandidates();
        if (!printerRef.current && selected) { printerRef.current = selected; setPrinter(selected); }
        const next = { available: true, paired: true, mode: jobs.mode, instanceId: nextInstanceId, printers: printers.printers, jobs: jobs.jobs, template: jobs.template };
        agentRef.current = next;
        setAgent(next);
        const dimensionKey = `${jobs.template.widthMm}x${jobs.template.heightMm}`;
        if (dimensionsRef.current !== dimensionKey) { dimensionsRef.current = dimensionKey; setWidthMm(jobs.template.widthMm); setHeightMm(jobs.template.heightMm); }
      } catch (error) {
        if (pollId !== pollSequence.current) return;
        clearAutomaticCandidates();
        const next = { ...agentRef.current, available: true, paired: true, mode: health.mode, instanceId: nextInstanceId, error: `Не удалось получить состояние принтера: ${error instanceof Error ? error.message : "ошибка"}` };
        agentRef.current = next;
        setAgent(next);
      }
    } catch (error) {
      if (pollId !== pollSequence.current) return;
      clearAutomaticCandidates();
      agentInstanceRef.current = null;
      const message = error instanceof Error ? error.message : "Агент недоступен";
      const next = { ...agentRef.current, available: false, paired: false, error: message };
      agentRef.current = next;
      setAgent(next);
    }
  }, [api, clearAutomaticCandidates]);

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
    let invalidEvent: number | null = null;
    for (const event of events) {
      if (event.sequence <= cursor) continue;
      let kind: TicketKind | null = null;
      if (event.command === "participant_queued") kind = "waitlist";
      if (event.command === "participant_seated" || event.command === "queue_head_seated") kind = "seat";
      if (kind) {
        const ticket = makeTicketFromEvent(event, kind);
        if (!ticket) { invalidEvent = event.sequence; break; }
        const id = idFor(snapshot.session.id, event.sequence, kind);
        additions.push({ id, kind, ticket });
        const currentAgent = agentRef.current;
        const selectedPrinter = printerRef.current;
        if (autoPrintRef.current && currentAgent.available && currentAgent.paired && currentAgent.mode === "spooler" && currentAgent.instanceId && currentAgent.printers.some(entry => entry.name === selectedPrinter && entry.status === "ready")) {
          autoCandidates.current.set(id, { generation: autoGeneration.current, printer: selectedPrinter, instanceId: currentAgent.instanceId });
        }
      }
      nextCursor = event.sequence;
    }
    if (invalidEvent !== null) setNotice(`Печать остановлена: событие #${invalidEvent} не содержит достаточных неизменяемых данных билета. Журнал не пропущен; требуется проверка события.`);
    const byId = new Map([...current.pending, ...additions].map(item => [item.id, item]));
    const next = { cursors: { ...current.cursors, [snapshot.session.id]: nextCursor }, pending: [...byId.values()] };
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
    setOutboxVersion(value => value + 1);
    if (additions.length) setNotice(`${additions.length} билет(а) созданы из событий; автоматическая печать ${autoPrint ? "разрешена только для новых событий" : "выключена"}.`);
  }, [snapshot, agent.available, agent.paired, agent.mode, agent.instanceId, agent.printers, printer]);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => window.clearInterval(timer);
  }, [poll]);

  const verifyAutoPrintCandidate = useCallback(async (candidate: AutoCandidate) => {
    if (!isCandidateCurrent(candidate)) return false;
    try {
      const checkHealth = async () => {
        const response = await fetch(`${AGENT}/health`, { cache: "no-store" });
        if (!response.ok) return null;
        return response.json();
      };
      const firstHealth = await checkHealth();
      if (!firstHealth?.paired || firstHealth.mode !== "spooler" || firstHealth.instanceId !== candidate.instanceId || !isCandidateCurrent(candidate)) return false;
      const printers = await api("/api/printers");
      if (!isCandidateCurrent(candidate) || !printers.printers?.some((item: { name: string; status: string }) => item.name === candidate.printer && item.status === "ready")) return false;
      const finalHealth = await checkHealth();
      return Boolean(finalHealth?.paired && finalHealth.mode === "spooler" && finalHealth.instanceId === candidate.instanceId && isCandidateCurrent(candidate));
    } catch {
      clearAutomaticCandidates();
      return false;
    }
  }, [api, clearAutomaticCandidates, isCandidateCurrent]);

  useEffect(() => {
    if (!agent.paired || !agent.available) { clearAutomaticCandidates(); return; }
    if (flushing.current) return;
    const pending = outbox().pending;
    if (!pending.length) return;
    flushing.current = true;
    void (async () => {
      for (const item of pending) {
        try {
          await api("/api/jobs", { method: "POST", body: JSON.stringify(item) });
          const stored = outbox();
          localStorage.setItem(STORE_KEY, JSON.stringify({ ...stored, pending: stored.pending.filter(entry => entry.id !== item.id) }));
          const candidate = autoCandidates.current.get(item.id);
          if (candidate) {
            autoCandidates.current.delete(item.id);
            if (await verifyAutoPrintCandidate(candidate) && isCandidateCurrent(candidate)) {
              const printPath = `/api/jobs/${encodeURIComponent(item.id)}/print?printer=${encodeURIComponent(candidate.printer)}&expectedInstanceId=${encodeURIComponent(candidate.instanceId)}`;
              await api(printPath, { method: "POST" });
            }
          }
        } catch { autoCandidates.current.delete(item.id); break; }
      }
      await poll(); flushing.current = false;
    })().catch(() => { clearAutomaticCandidates(); flushing.current = false; });
  }, [agent.available, agent.paired, agent.jobs.length, agent.mode, agent.printers, printer, api, poll, outboxVersion, clearAutomaticCandidates, verifyAutoPrintCandidate, isCandidateCurrent]);

  async function pair() {
    try {
      const data = await api("/api/pair", { method: "POST", body: JSON.stringify({ code: pairCode.trim() }) });
      tokenRef.current = data.token; localStorage.setItem(TOKEN_KEY, data.token); setToken(data.token); setPairCode(""); setNotice("Локальный агент подключён на этом браузере."); await poll();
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
    const activeToken = tokenRef.current;
    clearAutomaticCandidates(); tokenRef.current = ""; localStorage.removeItem(TOKEN_KEY); setToken("");
    try { await api("/api/unpair", { method: "POST", headers: activeToken ? { authorization: `Bearer ${activeToken}` } : {} }); setNotice("Браузер отключён. Новый одноразовый код показан в окне агента."); await poll(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось отключить браузер"); }
  }
  const previewWidth = selected?.template?.widthMm ?? widthMm;
  const previewHeight = selected?.template?.heightMm ?? heightMm;
  const preview = selected ? templateHtml(selected.ticket, previewWidth, previewHeight) : "";

  return <section aria-label="Тестовая печать билетов" className="space-y-3 rounded-xl border border-amber-500/30 bg-zinc-950 p-3">
    <header className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">Билеты · локальный агент</h2><p className="text-xs text-zinc-400">Только синтетические данные · печать не влияет на посадку</p></div><div className={`rounded px-2 py-1 text-xs ${agent.available ? "bg-emerald-950 text-emerald-200" : "bg-red-950 text-red-200"}`}>{agent.available ? `Агент доступен · ${agent.mode === "spooler" ? "системная печать" : "симуляция"}` : "Агент не подключён"}</div></header>
    {!agent.paired ? <div style={{ display: "flex", flexWrap: "wrap", minWidth: 0 }} className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="floor-print-pair-code">Код подключения агента</label><input id="floor-print-pair-code" value={pairCode} onChange={event => setPairCode(event.target.value)} placeholder="Код с экрана локального агента" style={{ minWidth: 0, flex: "1 1 200px" }} className="min-h-10 min-w-0 flex-1 rounded bg-zinc-800 px-3"/><button disabled={!agent.available || !pairCode.trim()} onClick={() => void pair()} className="min-h-10 rounded bg-amber-400 px-3 font-semibold text-black disabled:opacity-40">Подключить</button></div> : <>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_100px_100px_auto]"><label className="text-xs text-zinc-300">Принтер<select aria-label="Принтер" value={printer} onChange={event => selectPrinter(event.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2">{agent.printers.map(item => <option key={item.name} value={item.name}>{item.name} · {item.status === "ready" ? "готов" : item.status === "paper_out" ? "нет бумаги" : "не подключён"}</option>)}</select></label><label className="text-xs text-zinc-300">Ширина, мм<input type="number" min="30" max="120" value={widthMm} onChange={event => setWidthMm(Number(event.target.value))} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"/></label><label className="text-xs text-zinc-300">Высота, мм<input type="number" min="40" max="300" value={heightMm} onChange={event => setHeightMm(Number(event.target.value))} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"/></label><button onClick={() => void saveTemplate()} className="mt-5 min-h-10 rounded border border-white/20 px-3">Размер</button></div>
      <div className="flex flex-wrap items-end gap-2"><label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={autoPrint} onChange={event => updateAutoPrint(event.target.checked)} /> Автоматически печатать только новые билеты</label><button disabled={!agent.paired} onClick={() => void createTestTicket()} className="min-h-10 rounded border border-amber-500/60 px-3">Создать тестовый билет</button><button disabled={!agent.paired} onClick={() => void unpair()} className="min-h-10 rounded border border-white/20 px-3">Отключить браузер</button><span className="text-xs text-zinc-400">Готовность spooler: {agent.printers.find(item => item.name === printer)?.status ?? "принтер не выбран"}. «Передано spooler» не означает подтверждённую физическую печать.</span></div>
    </>}
    {notice && <p role="status" className="rounded border border-white/10 bg-zinc-900 p-2 text-sm">{notice}</p>}
    {agent.error && <p role="status" className="text-sm text-red-200">{agent.error}; созданные билеты остаются в браузерной очереди до подключения агента.</p>}
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(260px,360px)]"><ol className="max-h-64 space-y-2 overflow-y-auto">{latest.map(job => <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-zinc-900 p-2 text-sm"><div><b>{job.kind === "seat" ? `Стол ${job.ticket.tableNumber} · место ${job.ticket.seatNumber}` : `Очередь № ${job.ticket.queueNumber}`}</b><div>{job.ticket.nickname} · {job.ticket.ticketNumber}</div><div className="text-xs text-zinc-400">{job.status === "queued" ? "Ожидает печати" : job.status === "simulated" ? "Симуляция · не печатался" : job.status === "spooler_submitted" ? "Передано системной печати · не подтверждено физически" : job.status === "uncertain" ? "Результат неизвестен · проверьте принтер" : job.status === "blocked_printer" ? job.message || "Принтер недоступен" : job.message || job.status}</div></div><div className="flex flex-wrap gap-2"><button onClick={() => setSelected(job)} className="min-h-9 rounded border border-white/20 px-2">Просмотр</button>{job.status === "queued" || job.status === "failed_safe_retry" || job.status === "blocked_printer" ? <button disabled={!agent.paired || !printer} onClick={() => void submitJob(job)} className="min-h-9 rounded bg-emerald-800 px-2 disabled:opacity-40">Печать</button> : null}{job.status === "uncertain" && <button onClick={() => void reprint(job)} className="min-h-9 rounded bg-amber-600 px-2">Повторить печать…</button>}{["simulated", "spooler_submitted", "physical_confirmed", "operator_resolved_no_reprint"].includes(job.status) && <button onClick={() => void reprint(job)} className="min-h-9 rounded bg-amber-600 px-2">Пере-печатать…</button>}{job.status === "spooler_submitted" && <button onClick={async () => { await api(`/api/jobs/${encodeURIComponent(job.id)}/confirm-physical`, { method: "POST" }); setNotice("Физическую печать отметил оператор после проверки билета."); await poll(); }} className="min-h-9 rounded border border-emerald-700 px-2">Подтвердить отпечаток</button>}{job.status === "uncertain" && <button onClick={async () => { await api(`/api/jobs/${encodeURIComponent(job.id)}/resolve-no-reprint`, { method: "POST" }); setNotice("Задание закрыто без повторной печати."); await poll(); }} className="min-h-9 rounded border border-white/20 px-2">Дубль не нужен</button>}</div></li>)}</ol>
      {selected && <div className="space-y-2 rounded border border-white/10 p-2"><div className="flex items-center justify-between text-sm font-semibold"><span>Предпросмотр · {previewWidth}×{previewHeight} мм</span><button aria-label="Закрыть предпросмотр" onClick={() => setSelected(null)}>×</button></div><iframe title="Предпросмотр синтетического билета" sandbox="" srcDoc={preview} style={{ aspectRatio: `${previewWidth} / ${previewHeight}`, minHeight: 280, maxHeight: 520 }} className="w-full bg-white"/><button disabled={!agent.paired || !printer || !["queued", "failed_safe_retry", "blocked_printer"].includes(selected.status)} onClick={() => void submitJob(selected)} className="min-h-10 w-full rounded bg-emerald-800 disabled:opacity-40">Отправить в {agent.mode === "spooler" ? "системную печать" : "симуляцию"}</button></div>}</div>
    <p className="text-xs text-zinc-500">Стабильный ID: событие Shadow-сессии. Пересадка и обновление страницы не создают повторный билет. Reprint всегда отдельное задание с подтверждением риска дубликата.</p>
  </section>;
}
