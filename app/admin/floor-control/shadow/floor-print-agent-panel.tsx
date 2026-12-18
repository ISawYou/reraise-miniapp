"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { ticketFromShadowEvent } from "../../../../lib/floor-print-ticket.mjs";
import { filterShadowPrintJobsForSession } from "@/lib/floor-shadow-print-jobs";
import { fetchFloorPrintAgent, FLOOR_PRINT_AGENT_ORIGIN, getAgentPageOriginPolicy, queryLoopbackPermission, type AgentPageOriginPolicy, type LoopbackPermissionState } from "@/lib/floor-print-agent-browser";

type TicketKind = "seat" | "waitlist";
type Ticket = { tournamentName: string; tournamentStartsAt?: string | null; issuedAt?: string | null; nickname: string; ticketNumber: string; startingStack: number; kind: TicketKind; tableNumber?: number; seatNumber?: number; queueNumber?: number; testLabel?: boolean };
type PrintTemplate = { widthMm: number; heightMm: number; mediaMode: "label" | "continuous" };
type PrintJob = { id: string; kind: TicketKind; ticket: Ticket; text: string; pngBase64?: string; previewDataUrl?: string; status: string; message?: string; parentId?: string; spoolerJobId?: string; createdAt: string; template?: PrintTemplate };
type Snapshot = {
  session: { id: string; status: string; revision: number };
  tables: Array<{ id: string; tableNumber: number }>;
  participants: Array<{ id: string; number: number; name: string; state: string; tableId: string | null; seatNumber: number | null; queueNumber: number | null }>;
  events: Array<{ sequence: number; command: string; payload: Record<string, unknown> }>;
};
type AgentState = { available: boolean; paired: boolean; mode?: string; instanceId?: string | null; error?: string; printers: Array<{ name: string; status: string }>; jobs: PrintJob[]; template: PrintTemplate };
type AutoCandidate = { generation: number; printer: string; instanceId: string };

const AGENT = FLOOR_PRINT_AGENT_ORIGIN;
const TOKEN_KEY = "reraise.floor.print.agent.token.v1";
const PRINTER_KEY = "reraise.floor.print.agent.printer.v1";
const STORE_KEY = "reraise.floor.print.agent.outbox.v1";
const initialAgent: AgentState = { available: false, paired: false, printers: [], jobs: [], template: { widthMm: 80, heightMm: 120, mediaMode: "label" } };
function idFor(sessionId: string, sequence: number, kind: TicketKind) { return `shadow:${sessionId}:event:${sequence}:${kind}`; }
export function isXp365bPrinterName(name: string) { return name.toLowerCase().replace(/[^a-z0-9]/g, "").includes("xp365b"); }
export function makeTicketFromEvent(event: Snapshot["events"][number], kind: TicketKind): Ticket | null {
  return ticketFromShadowEvent(event, kind);
}
export function ShadowPrintAgentPanel({ snapshot, onAutoPrintStatus }: { snapshot: Snapshot; onAutoPrintStatus?: (state: { enabled: boolean; ready: boolean }) => void }) {
  const [agent, setAgent] = useState(initialAgent);
  const [originPolicy, setOriginPolicy] = useState<AgentPageOriginPolicy | null>(null);
  const [originAccessReady, setOriginAccessReady] = useState(false);
  const [loopbackPermission, setLoopbackPermission] = useState<LoopbackPermissionState>("prompt");
  const [originAccessNotice, setOriginAccessNotice] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [printer, setPrinter] = useState("");
  const [widthMm, setWidthMm] = useState(80);
  const [heightMm, setHeightMm] = useState(120);
  const [mediaMode, setMediaMode] = useState<"label" | "continuous">("label");
  const [notice, setNotice] = useState("");
  const [testPrintNotice, setTestPrintNotice] = useState("");
  const [testPrintBusy, setTestPrintBusy] = useState(false);
  const testPrintInFlight = useRef(false);
  const [selected, setSelected] = useState<PrintJob | null>(null);
  const [outboxVersion, setOutboxVersion] = useState(0);
  const [token, setToken] = useState("");
  const [autoPrint, setAutoPrint] = useState(false);
  const [printingJobId, setPrintingJobId] = useState("");
  const autoCandidates = useRef(new Map<string, AutoCandidate>());
  const scanKey = useRef("");
  const flushing = useRef(false);
  const printerRef = useRef("");
  const tokenRef = useRef("");
  const agentRef = useRef<AgentState>(agent);
  const agentInstanceRef = useRef<string | null>(null);
  const autoPrintRef = useRef(false);
  const autoGeneration = useRef(0);
  const previousSessionId = useRef(snapshot.session.id);
  const pollSequence = useRef(0);
  const dimensionsRef = useRef("label:80x120");
  const focusedTicket = useRef(false);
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
  useLayoutEffect(() => {
    if (previousSessionId.current === snapshot.session.id) return;
    previousSessionId.current = snapshot.session.id;
    updateAutoPrint(false);
  }, [snapshot.session.id, updateAutoPrint]);
  const selectPrinter = useCallback((name: string) => {
    if (printerRef.current !== name) clearAutomaticCandidates();
    printerRef.current = name;
    if (name) localStorage.setItem(PRINTER_KEY, name);
    else localStorage.removeItem(PRINTER_KEY);
    setPrinter(name);
  }, [clearAutomaticCandidates]);

  useEffect(() => {
    let active = true;
    const policy = getAgentPageOriginPolicy(window.location.origin);
    setOriginPolicy(policy);
    if (policy === "local") {
      setLoopbackPermission("granted");
      setOriginAccessReady(true);
      return () => { active = false; };
    }
    if (policy === "unsupported") {
      setOriginAccessNotice("Локальная печать доступна с https://re-raise.ru или разрешённого локального адреса.");
      return () => { active = false; };
    }
    if (!window.isSecureContext) {
      setLoopbackPermission("denied");
      setOriginAccessNotice("Для HTTPS-доступа к локальному агенту нужен защищённый контекст. Откройте сайт по действующему HTTPS адресу.");
      return () => { active = false; };
    }
    void queryLoopbackPermission().then(permission => {
      if (!active) return;
      setLoopbackPermission(permission);
      if (permission === "granted") setOriginAccessReady(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!originAccessReady) return;
    let active = true;
    const url = new URL(window.location.href);
    const bootstrapToken = new URLSearchParams(url.hash.slice(1)).get("floorAgent");
    if (!bootstrapToken) {
      setToken(window.localStorage.getItem(TOKEN_KEY) || "");
      return () => { active = false; };
    }
    void (async () => {
      try {
        const healthResponse = await fetchFloorPrintAgent(`${AGENT}/health`, { cache: "no-store" });
        const health = await healthResponse.json();
        if (!healthResponse.ok || !health.paired || health.mode !== "spooler") throw new Error("Агент не подтвердил текущее подключение");
        const printerResponse = await fetchFloorPrintAgent(`${AGENT}/api/printers`, { headers: { authorization: `Bearer ${bootstrapToken}` }, cache: "no-store" });
        if (!printerResponse.ok) throw new Error("Токен агента не прошёл проверку");
        if (!active) return;
        window.history.replaceState(null, "", `${url.pathname}${url.search}`);
        window.localStorage.setItem(TOKEN_KEY, bootstrapToken);
        tokenRef.current = bootstrapToken;
        setToken(bootstrapToken);
        setNotice("Подключение существующего локального агента восстановлено.");
      } catch (error) {
        if (active) {
          window.history.replaceState(null, "", `${url.pathname}${url.search}`);
          setNotice(error instanceof Error ? error.message : "Не удалось проверить локальный агент");
        }
      }
    })();
    return () => { active = false; };
  }, [originAccessReady]);
  const latest = useMemo(() => filterShadowPrintJobsForSession(agent.jobs, snapshot.session.id).slice().reverse(), [agent.jobs, snapshot.session.id]);
  const autoPrintReady = autoPrint && agent.available && agent.paired && agent.mode === "spooler" && Boolean(printer) && Boolean(agent.instanceId) && agent.printers.some(item => item.name === printer && item.status === "ready");
  useEffect(() => { onAutoPrintStatus?.({ enabled: autoPrint, ready: autoPrintReady }); }, [autoPrint, autoPrintReady, onAutoPrintStatus]);

  function outbox(): { cursors: Record<string, number>; pending: Array<{ id: string; kind: TicketKind; ticket: Ticket }> } {
    try { const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); return { cursors: parsed.cursors || {}, pending: parsed.pending || [] }; } catch { return { cursors: {}, pending: [] }; }
  }
  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("content-type", "application/json");
    if (tokenRef.current) headers.set("authorization", `Bearer ${tokenRef.current}`);
    const response = await fetchFloorPrintAgent(`${AGENT}${path}`, { ...init, headers, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) { clearAutomaticCandidates(); tokenRef.current = ""; localStorage.removeItem(TOKEN_KEY); setToken(""); const next = { ...initialAgent, available: true, error: "Подключение устарело. Введите новый код локального агента." }; agentRef.current = next; setAgent(next); }
    if (!response.ok) {
      const error = new Error(data.error || `Локальный агент: HTTP ${response.status}`) as Error & { status?: number; job?: PrintJob };
      error.status = response.status;
      error.job = data.job;
      throw error;
    }
    return data;
  }, [clearAutomaticCandidates]);
  const poll = useCallback(async () => {
    if (!originAccessReady) return;
    const pollId = ++pollSequence.current;
    try {
      const healthResponse = await fetchFloorPrintAgent(`${AGENT}/health`, { cache: "no-store" });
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
        const preferred = printerRef.current || localStorage.getItem(PRINTER_KEY) || "";
        const present = printers.printers.find((item: { name: string; status: string }) => item.name === preferred);
        const selected = present ?? printers.printers.find((item: { name: string; status: string }) => isXp365bPrinterName(item.name) && item.status === "ready")
          ?? printers.printers.find((item: { name: string; status: string }) => item.status === "ready")
          ?? printers.printers[0];
        if (preferred && !present) clearAutomaticCandidates();
        if ((selected?.name ?? "") !== printerRef.current) selectPrinter(selected?.name ?? "");
        const next = { available: true, paired: true, mode: jobs.mode, instanceId: nextInstanceId, printers: printers.printers, jobs: jobs.jobs, template: jobs.template };
        agentRef.current = next;
        setAgent(next);
        const ticketNumber = new URLSearchParams(window.location.search).get("printTicket");
        if (ticketNumber && !focusedTicket.current) {
          const target = jobs.jobs.find((job: PrintJob) => job.ticket?.ticketNumber === ticketNumber && job.status === "queued");
          if (target) {
            focusedTicket.current = true;
            setSelected(target);
            window.requestAnimationFrame(() => {
              document.getElementById("floor-print-agent-panel")?.scrollIntoView({ block: "start", behavior: "instant" });
              window.requestAnimationFrame(() => document.getElementById("floor-print-agent-submit")?.scrollIntoView({ block: "center", behavior: "instant" }));
            });
          }
        }
        const nextMediaMode = jobs.template.mediaMode === "continuous" ? "continuous" : "label";
        const dimensionKey = `${nextMediaMode}:${jobs.template.widthMm}x${jobs.template.heightMm}`;
        if (dimensionsRef.current !== dimensionKey) { dimensionsRef.current = dimensionKey; setMediaMode(nextMediaMode); setWidthMm(jobs.template.widthMm); setHeightMm(jobs.template.heightMm); }
      } catch (error) {
        if (pollId !== pollSequence.current) return;
        clearAutomaticCandidates();
        const status = (error as Error & { status?: number }).status;
        if (status === 401) {
          const next = { ...initialAgent, available: true, paired: false, mode: health.mode, instanceId: nextInstanceId, error: "Токен этого браузера устарел. Введите новый код подключения агента." };
          agentRef.current = next;
          setAgent(next);
          return;
        }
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
  }, [api, clearAutomaticCandidates, originAccessReady, selectPrinter]);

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
      if (event.command === "player_admitted" || event.command === "running_player_admitted") {
        const ticketKind = (event.payload.result as { ticketKind?: unknown } | undefined)?.ticketKind;
        if (ticketKind === "waitlist" || ticketKind === "seat") kind = ticketKind;
      }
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
    if (additions.length && invalidEvent === null) setNotice(`${additions.length} билет(а) созданы из событий; автоматическая печать ${autoPrintReady ? "включена только для новых событий" : "выключена или принтер не готов"}.`);
  }, [snapshot, agent.available, agent.paired, agent.mode, agent.instanceId, agent.printers, printer, autoPrint, autoPrintReady]);

  useEffect(() => {
    if (!originAccessReady) return;
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => window.clearInterval(timer);
  }, [poll, originAccessReady]);

  const verifyAutoPrintCandidate = useCallback(async (candidate: AutoCandidate) => {
    if (!isCandidateCurrent(candidate)) return false;
    try {
      const checkHealth = async () => {
        const response = await fetchFloorPrintAgent(`${AGENT}/health`, { cache: "no-store" });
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

  async function enableProductionLoopbackAccess() {
    if (originPolicy !== "production") return;
    if (!window.isSecureContext) {
      setLoopbackPermission("denied");
      setOriginAccessNotice("Локальный агент доступен только из защищённого контекста. Откройте https://re-raise.ru с действительным HTTPS сертификатом.");
      return;
    }
    setOriginAccessNotice("Проверяю доступ к локальному агенту. Подтвердите запрос браузера, если он появится.");
    // This first request is intentionally issued directly from the administrator's click.
    const request = fetchFloorPrintAgent(`${AGENT}/health`, { cache: "no-store" });
    try {
      const response = await request;
      if (!response.ok) throw new Error(`Агент ответил HTTP ${response.status}`);
      setLoopbackPermission("granted");
      setOriginAccessReady(true);
      setOriginAccessNotice("Доступ браузера к локальному агенту разрешён. Проверяю pairing и принтер.");
    } catch (error) {
      const permission = await queryLoopbackPermission();
      setLoopbackPermission(permission);
      if (permission === "granted") {
        setOriginAccessReady(true);
        setOriginAccessNotice(`Браузер разрешил локальный доступ, но агент пока не подтвердил ответ: ${error instanceof Error ? error.message : "проверьте, что агент запущен"}.`);
      } else if (permission === "denied") {
        setOriginAccessNotice("Доступ заблокирован браузером. Разрешите re-raise.ru доступ к локальным приложениям/устройствам в настройках сайта и нажмите «Проверить снова».");
      } else {
        setOriginAccessNotice(`Не удалось подключиться к 127.0.0.1:3917: ${error instanceof Error ? error.message : "проверьте запуск агента"}. Проверьте разрешение Loopback network в браузере.`);
      }
    }
  }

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
    if (printingJobId) return;
    const currentAgent = agentRef.current;
    const selectedPrinter = printerRef.current;
    if (!currentAgent.available || !currentAgent.paired || (currentAgent.mode !== "spooler" && currentAgent.mode !== "simulation") || !currentAgent.instanceId || !currentAgent.printers.some(item => item.name === selectedPrinter && item.status === "ready")) {
      setNotice("Отправка не запущена: этот браузер, агент или выбранный принтер сейчас не готовы.");
      return;
    }
    setPrintingJobId(job.id);
    try {
      const path = `/api/jobs/${encodeURIComponent(job.id)}/print?printer=${encodeURIComponent(selectedPrinter)}&expectedInstanceId=${encodeURIComponent(currentAgent.instanceId)}`;
      const data = await api(path, { method: "POST" });
      setNotice(data.job?.message || data.job?.status || "Результат не получен; проверьте состояние задания.");
      if (data.job) setSelected(data.job as PrintJob);
      await poll();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Не удалось отправить билет. Проверьте очередь; повтор не выполнялся.");
      await poll();
    } finally { setPrintingJobId(""); }
  }
  const testJobId = `test:frontdesk:${snapshot.session.id}:one-click-v1`;
  const testTicket: Ticket = {
    tournamentName: "TEST · НЕ ДЛЯ ИГРЫ",
    nickname: "TEST PRINT",
    ticketNumber: `TEST-${snapshot.session.id.slice(0, 8).toUpperCase()}`,
    startingStack: 0,
    kind: "seat",
    tableNumber: 1,
    seatNumber: 1,
    testLabel: true,
  };
  const existingTestJob = agent.jobs.find(job => job.id === testJobId);
  const safeToPrintTest = !existingTestJob || ["queued", "failed_safe_retry", "blocked_printer"].includes(existingTestJob.status);
  const continuousTestMediaReady = agent.template.mediaMode === "continuous" && agent.template.widthMm === 80 && agent.template.heightMm === 70;
  const testPrinterReady = isXp365bPrinterName(printer) && agent.printers.some(item => item.name === printer && item.status === "ready");
  async function printTestTicket() {
    if (testPrintInFlight.current) return;
    if (!agentRef.current.available || !agentRef.current.paired || agentRef.current.mode !== "spooler" || !testPrinterReady || !continuousTestMediaReady || !safeToPrintTest) return;
    testPrintInFlight.current = true;
    setTestPrintBusy(true);
    setTestPrintNotice("Создаю одно синтетическое задание…");
    let printRequestStarted = false;
    try {
      const created = await api("/api/jobs", { method: "POST", body: JSON.stringify({ id: testJobId, kind: "seat", ticket: testTicket }) });
      const job = created.job as PrintJob;
      if (!["queued", "failed_safe_retry", "blocked_printer"].includes(job.status)) {
        setTestPrintNotice(job.status === "spooler_submitted"
          ? "Этот тестовый билет уже передан в CUPS. Повтор не запускался; физический выход бумаги должен подтвердить владелец."
          : `Повтор заблокирован: состояние задания «${job.status}». Проверьте очередь принтера; автоматического повтора нет.`);
        await poll();
        return;
      }
      setSelected(job);
      const instanceId = agentRef.current.instanceId;
      if (!instanceId) throw new Error("У агента нет идентификатора текущего экземпляра; печать не запускалась.");
      printRequestStarted = true;
      const submitted = await api(`/api/jobs/${encodeURIComponent(testJobId)}/print?printer=${encodeURIComponent(printer)}&expectedInstanceId=${encodeURIComponent(instanceId)}`, { method: "POST" });
      const status = submitted.job?.status;
      if (submitted.job) setSelected(submitted.job as PrintJob);
      if (status === "spooler_submitted") {
        const spoolerId = typeof submitted.job?.spoolerJobId === "string" ? ` · задание ${submitted.job.spoolerJobId}` : "";
        setTestPrintNotice(`Задание ${testTicket.ticketNumber} передано в CUPS${spoolerId} на ${printer}. Физический выход бумаги не подтверждён.`);
      } else {
        setTestPrintNotice(`Системная печать вернула статус «${status ?? "неизвестен"}». Физический выход бумаги не подтверждён; автоматического повтора не будет.`);
      }
      await poll();
    } catch (error) {
      const failure = error as Error & { job?: PrintJob };
      if (failure.job) setSelected(failure.job);
      const safeRetry = ["failed_safe_retry", "blocked_printer"].includes(failure.job?.status ?? "");
      setTestPrintNotice(printRequestStarted
        ? `${failure.message}. ${safeRetry ? "Запрос не был передан на печать; задание можно повторить вручную." : "Результат отправки может быть неизвестен. Проверьте CUPS; повтор автоматически не выполняется."}`
        : `Не удалось создать тестовое задание: ${failure.message}. Отправка в CUPS не запускалась.`);
      await poll().catch(() => undefined);
    } finally {
      testPrintInFlight.current = false;
      setTestPrintBusy(false);
    }
  }
  async function reprint(job: PrintJob) {
    if (!manualSubmissionReady) { setNotice("Повтор не создан: этот браузер, агент или принтер сейчас не готовы."); return; }
    if (!window.confirm("Возможен дубликат: предыдущий вывод мог физически напечататься. Создать отдельное задание повторной печати?")) return;
    if (printingJobId) return;
    setPrintingJobId(job.id);
    try {
      let copy: PrintJob | undefined;
      try {
        const created = await api(`/api/jobs/${encodeURIComponent(job.id)}/reprint`, { method: "POST", body: JSON.stringify({ confirmDuplicatePossible: true }) });
        copy = created.job as PrintJob;
      } catch (error) {
        const existing = (error as Error & { job?: PrintJob }).job;
        if (existing?.status === "queued") copy = existing;
        else throw error;
      }
      if (!copy) throw new Error("Агент не вернул отдельное задание повторной печати.");
      setSelected(copy);
      const currentAgent = agentRef.current;
      const selectedPrinter = printerRef.current;
      if (copy.status !== "queued" || !currentAgent.available || !currentAgent.paired || (currentAgent.mode !== "spooler" && currentAgent.mode !== "simulation") || !currentAgent.instanceId || !currentAgent.printers.some(item => item.name === selectedPrinter && item.status === "ready")) {
        setNotice(`Повторное задание ${copy.id} создано, но не отправлено: агент или принтер не готов. Автоматического повтора не будет.`);
        await poll();
        return;
      }
      const path = `/api/jobs/${encodeURIComponent(copy.id)}/print?printer=${encodeURIComponent(selectedPrinter)}&expectedInstanceId=${encodeURIComponent(currentAgent.instanceId)}`;
      const submitted = await api(path, { method: "POST" });
      if (submitted.job) setSelected(submitted.job as PrintJob);
      setNotice(submitted.job?.message || `Повторное задание ${copy.id} отправлено. Физический выход подтверждает только владелец.`);
      await poll();
    } catch (error) {
      setNotice(`${error instanceof Error ? error.message : "Не удалось отправить повтор"}. Повторного запроса автоматически не будет.`);
      await poll().catch(() => undefined);
    } finally { setPrintingJobId(""); }
  }
  async function saveTemplate() {
    try { await api("/api/template", { method: "POST", body: JSON.stringify({ widthMm, heightMm, mediaMode }) }); dimensionsRef.current = `${mediaMode}:${widthMm}x${heightMm}`; setNotice(`Параметры нового билета сохранены: ${mediaMode === "continuous" ? "непрерывная лента" : "этикетка"}, ${widthMm}×${heightMm} мм.`); await poll(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Размеры не сохранены"); }
  }
  async function unpair() {
    const activeToken = tokenRef.current;
    clearAutomaticCandidates(); tokenRef.current = ""; localStorage.removeItem(TOKEN_KEY); setToken("");
    try { await api("/api/unpair", { method: "POST", headers: activeToken ? { authorization: `Bearer ${activeToken}` } : {} }); setNotice("Браузер отключён. Новый одноразовый код показан в окне агента."); await poll(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось отключить браузер"); }
  }
  const previewWidth = selected?.template?.widthMm ?? widthMm;
  const previewHeight = selected?.template?.heightMm ?? heightMm;
  const manualSubmissionReady = agent.available && agent.paired && (agent.mode === "spooler" || agent.mode === "simulation") && Boolean(printer) && agent.printers.some(item => item.name === printer && item.status === "ready");
  const playerTickets = latest.filter(job => !job.ticket.testLabel && !job.ticket.ticketNumber.startsWith("TEST-")).slice(0, 6);

  return <section id="floor-print-agent-panel" aria-label="Тестовая печать билетов" className="space-y-3 rounded-xl border border-amber-500/30 bg-zinc-950 p-3">
    <header className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">Печать билета</h2><p className="text-xs text-zinc-400">Только синтетические данные · автопечать {autoPrint ? "включена только для новых билетов" : "выключена"}</p></div><div className={`rounded px-2 py-1 text-xs ${agent.available && agent.paired ? "bg-emerald-950 text-emerald-200" : "bg-red-950 text-red-200"}`}>{!agent.available ? "Агент недоступен" : !agent.paired ? "Этот браузер не подключён к агенту" : `Агент подключён · ${agent.mode === "spooler" ? "системная печать" : "симуляция"}`}</div></header>
    {originPolicy === "production" && !originAccessReady && <div className="space-y-2 rounded-lg border border-amber-400/40 bg-amber-950/30 p-3"><p className="text-sm">Браузер должен отдельно разрешить сайту доступ к локальному агенту на этом компьютере. Первый запрос не выполняется при открытии страницы и будет отправлен только после нажатия кнопки.</p><button onClick={() => void enableProductionLoopbackAccess()} className="min-h-11 rounded bg-amber-400 px-4 font-bold text-black">{loopbackPermission === "denied" ? "Проверить разрешение снова" : "Подключить локальный агент"}</button>{loopbackPermission === "denied" && <p className="text-xs text-amber-100">Если браузер отказал, разрешите re-raise.ru доступ к локальным приложениям/устройствам в настройках сайта, затем нажмите кнопку ещё раз.</p>}</div>}
    {originPolicy === "unsupported" && <p role="status" className="rounded border border-red-500/30 p-2 text-sm text-red-200">{originAccessNotice || "Этот адрес не разрешён для доступа к локальному агенту."}</p>}
    {originPolicy === "production" && originAccessNotice && <p role="status" className="rounded border border-white/10 bg-zinc-900 p-2 text-sm">{originAccessNotice}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <button data-testid="frontdesk-print-test" disabled={!agent.available || !agent.paired || agent.mode !== "spooler" || !testPrinterReady || !continuousTestMediaReady || !safeToPrintTest || testPrintBusy} onClick={() => void printTestTicket()} className="min-h-12 rounded-lg bg-emerald-600 px-5 text-base font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-40">{testPrintBusy ? "Передаю тестовый билет…" : existingTestJob?.status === "spooler_submitted" || existingTestJob?.status === "physical_confirmed" ? "Тест уже передан в CUPS" : "Напечатать тестовый билет"}</button>
      <span className="text-sm text-zinc-300">{!agent.available ? "Запустите локальный Print Agent." : !agent.paired ? "Подключите этот Front Desk браузер к существующему агенту." : agent.mode !== "spooler" ? "Нужен режим системной печати." : !testPrinterReady ? "XP-365B не выбран или не готов." : !continuousTestMediaReady ? "В настройках задайте Continuous 80×70 мм." : "XP-365B · Continuous 80×70 мм · 203 dpi · один ручной отправляемый билет."}</span>
    </div>
    {testPrintNotice && <p role="status" aria-live="polite" className="rounded border border-white/15 bg-zinc-900 p-3 text-sm">{testPrintNotice}</p>}
    {existingTestJob && <p role="status" className="text-sm text-zinc-300">Состояние тестового задания: {existingTestJob.status === "queued" ? "ожидает ручной отправки" : existingTestJob.status === "spooler_submitted" ? "передано CUPS, физический выход не подтверждён" : existingTestJob.status === "physical_confirmed" ? "оператор подтвердил физический выход" : existingTestJob.status === "uncertain" ? "результат неизвестен — проверьте очередь, повтор заблокирован" : existingTestJob.status}.</p>}
    <section aria-label="Билеты участников" className="rounded-lg border border-white/10 bg-zinc-900 p-2">
      <h3 className="text-sm font-bold">Билеты принятых игроков</h3>
      {!playerTickets.length ? <p className="mt-1 text-xs text-zinc-400">После приёма игрока его место, состояние билета и ручная печать появятся здесь.</p> : <ul className="mt-2 grid gap-2 sm:grid-cols-2">{playerTickets.map(job => <li key={job.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded border border-white/10 p-2 text-sm"><div className="min-w-0"><b className="break-words">{job.ticket.nickname}</b><span className="block text-xs text-zinc-300">{job.kind === "seat" ? `Стол ${job.ticket.tableNumber} · место ${job.ticket.seatNumber}` : `FIFO № ${job.ticket.queueNumber}`} · билет {job.ticket.ticketNumber}</span><span className="block text-xs text-amber-200">{job.status === "queued" ? "Ожидает ручной печати" : job.status === "failed_safe_retry" || job.status === "blocked_printer" ? job.message || "Ошибка до отправки" : job.status === "spooler_submitted" ? `CUPS принял${job.spoolerJobId ? ` ${job.spoolerJobId}` : ""}; физический выход не подтверждён` : job.status === "uncertain" ? "Результат неизвестен · автоматического повтора нет" : job.status === "physical_confirmed" ? "Физический выход отметил оператор" : job.message || job.status}</span></div><div className="flex shrink-0 gap-2"><button onClick={() => setSelected(job)} className="min-h-9 rounded border border-white/20 px-2 text-xs">Предпросмотр</button>{["queued", "failed_safe_retry", "blocked_printer"].includes(job.status) ? <button disabled={!manualSubmissionReady||Boolean(printingJobId)} onClick={() => void submitJob(job)} className="min-h-9 rounded bg-emerald-800 px-2 text-xs disabled:opacity-40">{agent.mode === "simulation" ? "Симулировать" : "Напечатать"}</button> : ["uncertain", "spooler_submitted", "physical_confirmed", "simulated", "operator_resolved_no_reprint"].includes(job.status) ? <button disabled={!manualSubmissionReady||Boolean(printingJobId)} onClick={() => void reprint(job)} className="min-h-9 rounded bg-amber-700 px-2 text-xs disabled:opacity-40">{agent.mode === "simulation" ? "Симулировать повтор" : "Повторить…"}</button> : null}</div></li>)}</ul>}
    </section>
    <details className="rounded border border-white/10 bg-zinc-900/50 p-2">
      <summary className="cursor-pointer text-sm font-semibold">Настройки агента, очередь билетов и ручная печать билетов игроков</summary>
      <div className="mt-3 space-y-3">
    {!agent.paired ? <div style={{ display: "flex", flexWrap: "wrap", minWidth: 0 }} className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="floor-print-pair-code">Код подключения агента</label><input id="floor-print-pair-code" value={pairCode} onChange={event => setPairCode(event.target.value)} placeholder="Код с экрана локального агента" style={{ minWidth: 0, flex: "1 1 200px" }} className="min-h-10 min-w-0 flex-1 rounded bg-zinc-800 px-3"/><button disabled={!agent.available || !pairCode.trim()} onClick={() => void pair()} className="min-h-10 rounded bg-amber-400 px-3 font-semibold text-black disabled:opacity-40">Подключить</button></div> : <>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(170px,0.7fr)_100px_100px_auto]"><label className="text-xs text-zinc-300">Принтер<select aria-label="Принтер" value={printer} onChange={event => selectPrinter(event.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2">{agent.printers.map(item => <option key={item.name} value={item.name}>{item.name} · {item.status === "ready" ? "готов" : item.status === "paper_out" ? "нет бумаги" : "не подключён"}</option>)}</select></label><label className="text-xs text-zinc-300">Носитель<select aria-label="Носитель билета" value={mediaMode} onChange={event => { const next = event.target.value === "continuous" ? "continuous" : "label"; setMediaMode(next); setWidthMm(80); setHeightMm(next === "continuous" ? 70 : 120); }} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"><option value="label">Этикетка · 80×120</option><option value="continuous">Непрерывная лента · 80 мм</option></select></label><label className="text-xs text-zinc-300">Ширина, мм<input type="number" min="30" max={mediaMode === "continuous" ? 81 : 120} value={widthMm} onChange={event => setWidthMm(Number(event.target.value))} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"/></label><label className="text-xs text-zinc-300">Длина, мм<input type="number" min={mediaMode === "continuous" ? 60 : 40} max={mediaMode === "continuous" ? 80 : 300} value={heightMm} onChange={event => setHeightMm(Number(event.target.value))} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"/></label><button onClick={() => void saveTemplate()} className="mt-5 min-h-10 rounded border border-white/20 px-3">Сохранить</button></div>
      <div className="flex flex-wrap items-end gap-2"><label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={autoPrint} onChange={event => updateAutoPrint(event.target.checked)} /> Автоматически печатать только новые билеты</label><button disabled={!agent.paired} onClick={() => void unpair()} className="min-h-10 rounded border border-white/20 px-3">Отключить браузер</button><span className="text-xs text-zinc-400">Готовность spooler: {agent.printers.find(item => item.name === printer)?.status ?? "принтер не выбран"}. «Передано spooler» не означает подтверждённую физическую печать.</span></div>
    </>}
    {notice && <p role="status" className="rounded border border-white/10 bg-zinc-900 p-2 text-sm">{notice}</p>}
    {agent.error && <p role="status" className="text-sm text-red-200">{agent.error}; созданные билеты остаются в браузерной очереди до подключения агента.</p>}
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(260px,360px)]"><ol className="max-h-64 space-y-2 overflow-y-auto">{latest.map(job => <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-zinc-900 p-2 text-sm"><div><b>{job.kind === "seat" ? `Стол ${job.ticket.tableNumber} · место ${job.ticket.seatNumber}` : `Очередь № ${job.ticket.queueNumber}`}</b><div>{job.ticket.nickname} · {job.ticket.ticketNumber}</div><div className="text-xs text-zinc-400">{job.status === "queued" ? "Ожидает печати" : job.status === "simulated" ? "Симуляция · не печатался" : job.status === "spooler_submitted" ? "Передано системной печати · не подтверждено физически" : job.status === "uncertain" ? "Результат неизвестен · проверьте принтер" : job.status === "blocked_printer" ? job.message || "Принтер недоступен" : job.message || job.status}</div></div><div className="flex flex-wrap gap-2"><button onClick={() => setSelected(job)} className="min-h-9 rounded border border-white/20 px-2">Просмотр</button>{job.status === "queued" || job.status === "failed_safe_retry" || job.status === "blocked_printer" ? <button disabled={!agent.paired || !printer} onClick={() => void submitJob(job)} className="min-h-9 rounded bg-emerald-800 px-2 disabled:opacity-40">Печать</button> : null}{job.status === "uncertain" && <button onClick={() => void reprint(job)} className="min-h-9 rounded bg-amber-600 px-2">Повторить печать…</button>}{["simulated", "spooler_submitted", "physical_confirmed", "operator_resolved_no_reprint"].includes(job.status) && <button onClick={() => void reprint(job)} className="min-h-9 rounded bg-amber-600 px-2">Пере-печатать…</button>}{job.status === "spooler_submitted" && <button onClick={async () => { await api(`/api/jobs/${encodeURIComponent(job.id)}/confirm-physical`, { method: "POST" }); setNotice("Физическую печать отметил оператор после проверки билета."); await poll(); }} className="min-h-9 rounded border border-emerald-700 px-2">Подтвердить отпечаток</button>}{job.status === "uncertain" && <button onClick={async () => { await api(`/api/jobs/${encodeURIComponent(job.id)}/resolve-no-reprint`, { method: "POST" }); setNotice("Задание закрыто без повторной печати."); await poll(); }} className="min-h-9 rounded border border-white/20 px-2">Дубль не нужен</button>}</div></li>)}</ol>
      {selected && <div className="space-y-2 rounded border border-white/10 p-2"><div className="flex items-center justify-between text-sm font-semibold"><span>Предпросмотр фактического PNG · {previewWidth}×{previewHeight} мм · {selected.template?.mediaMode === "continuous" ? "непрерывная лента" : "этикетка"}</span><button aria-label="Закрыть предпросмотр" onClick={() => setSelected(null)}>×</button></div>{selected.previewDataUrl ? <Image src={selected.previewDataUrl} alt="Точный PNG-билет, который будет передан драйверу" width={Math.round(previewWidth / 25.4 * 203)} height={Math.round(previewHeight / 25.4 * 203)} unoptimized className="mx-auto block max-h-[520px] max-w-full border border-zinc-300 bg-white" style={{ aspectRatio: `${previewWidth} / ${previewHeight}` }}/> : <p role="alert" className="text-sm text-red-200">Для этого задания нет готового графического предпросмотра; печать заблокирована.</p>}<button id="floor-print-agent-submit" disabled={!selected.previewDataUrl || !manualSubmissionReady || !["queued", "failed_safe_retry", "blocked_printer"].includes(selected.status)} onClick={() => void submitJob(selected)} className="min-h-10 w-full rounded bg-emerald-800 disabled:opacity-40">Отправить в {agent.mode === "spooler" ? "системную печать" : "симуляцию"}</button></div>}</div>
      </div>
    </details>
    <p className="text-xs text-zinc-500">Автопечать затрагивает только новые события после включения; старые задания не отправляются. Ручная печать и каждый повтор требуют отдельного действия. CUPS acceptance не подтверждает выход бумаги.</p>
  </section>;
}
