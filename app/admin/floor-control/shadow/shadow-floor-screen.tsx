"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createFloorControlUuid } from "@/lib/floor-control-uuid";
import { ShadowPrintAgentPanel } from "./floor-print-agent-panel";
import { ShadowStaffGrantPanel } from "./shadow-staff-grant-panel";
import { LocalRoleSwitcher } from "./local-role-switcher";

type SessionSummary = { id: string; status: string; revision: number; createdAt: string };
type Snapshot = {
  session: { id: string; status: string; revision: number; permanentTenTableNumber: number; createdAt: string; tournamentName: string | null; tournamentStartsAt: string | null; startingStack: number; preparedTableCount: number };
  tables: Array<{ id: string; tableNumber: number; state: string; isPermanentTen: boolean; seats: Array<{ number: number; enabled: boolean; participant: { id: string; number: number; name: string } | null }> }>;
  participants: Array<{ id: string; number: number; name: string; arrivedAt: string | null; state: string; tableId: string | null; seatNumber: number | null; queueNumber: number | null }>;
  queue: Array<{ participantId: string; participantNumber: number; displayName: string; queueNumber: number; position: number }>;
  events: Array<{ sequence: number; command: string; payload: Record<string, unknown>; createdAt: string }>;
};

export function ShadowFloorScreen({ enabled, initialSessions }: { enabled: boolean; initialSessions: SessionSummary[] }) {
  const [sessions, setSessions] = useState(initialSessions);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [selectedParticipant, setSelectedParticipant] = useState("");
  const [tableNumberForTen, setTableNumberForTen] = useState(1);
  const [preparedTableCount, setPreparedTableCount] = useState(2);
  const [tournamentName, setTournamentName] = useState("TEST · PKO — локальная приёмка");
  const [tournamentStartsAt, setTournamentStartsAt] = useState("");
  const [startingStack, setStartingStack] = useState(50000);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [online, setOnline] = useState(true);
  const [nextSeat, setNextSeat] = useState("");
  const [showBalance, setShowBalance] = useState(false);
  const requestVersion = useRef(0);
  const pendingMutation = useRef<{ sessionId: string; key: string; body: Record<string, unknown> } | null>(null);
  const pendingCreation = useRef<{ key: string; body: Record<string, unknown> } | null>(null);
  const mutationInFlight = useRef(false);
  const snapshotRef = useRef<Snapshot | null>(null);
  snapshotRef.current = snapshot;

  const refreshSessions = useCallback(async () => {
    const r = await fetch("/api/admin/floor-control/shadow/sessions", { cache: "no-store" });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error ?? "Не удалось обновить список сессий");
    setSessions(data.sessions);
  }, []);

  const refresh = useCallback(async (id = selectedId): Promise<Snapshot | null> => {
    if (!id) { setSnapshot(null); return null; }
    const version = ++requestVersion.current;
    const r = await fetch(`/api/admin/floor-control/shadow/sessions/${id}`, { cache: "no-store" });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error ?? "Не удалось обновить сессию");
    if (version !== requestVersion.current || id !== selectedId) return null;
    const current = snapshotRef.current;
    if (current?.session.id === id && data.session.revision < current.session.revision) return current;
    setSnapshot(current => {
      if (current?.session.id === id && data.session.revision < current.session.revision) return current;
      return data;
    });
    setStale(false);
    return data;
  }, [selectedId]);

  useEffect(() => {
    const requestedSessionId = new URLSearchParams(window.location.search).get("sessionId");
    if (requestedSessionId && initialSessions.some(session => session.id === requestedSessionId)) setSelectedId(requestedSessionId);
  }, [initialSessions]);

  useEffect(() => {
    if (selectedId) void refresh(selectedId).catch(e => { setStale(true); setError(e.message); });
  }, [selectedId, refresh]);

  useEffect(() => {
    const availableSeats = snapshot?.tables.flatMap(table => table.state === "open"
      ? table.seats.filter(seat => seat.enabled && !seat.participant).map(seat => `${table.id}:${seat.number}`)
      : []) ?? [];
    if (!availableSeats.includes(nextSeat)) setNextSeat(availableSeats[0] ?? "");
  }, [snapshot, nextSeat]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const refreshOnReconnect = () => { setOnline(true); if (selectedId) void refresh(selectedId).catch(e => { setStale(true); setError(e.message); }); };
    const markOffline = () => { setOnline(false); setStale(true); };
    window.addEventListener("online", refreshOnReconnect);
    window.addEventListener("offline", markOffline);
    return () => { window.removeEventListener("online", refreshOnReconnect); window.removeEventListener("offline", markOffline); };
  }, [selectedId, refresh]);

  async function createSession(retry = false) {
    if (mutationInFlight.current || (pendingCreation.current && !retry) || (retry && !pendingCreation.current)) return;
    mutationInFlight.current = true;
    setBusy(true); setError(""); setMessage("");
    const creation = retry && pendingCreation.current ? pendingCreation.current : {
      key: createFloorControlUuid(), body: {
        permanentTenTableNumber: tableNumberForTen,
        preparedTableCount,
        tournamentName: tournamentName.trim(),
        tournamentStartsAt: tournamentStartsAt ? new Date(tournamentStartsAt).toISOString() : null,
        startingStack,
      },
    };
    pendingCreation.current = creation;
    let responseStatus = 0;
    let persisted = false;
    try {
      const r = await fetch("/api/admin/floor-control/shadow/sessions", {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": creation.key },
        body: JSON.stringify(creation.body),
      });
      responseStatus = r.status;
      const data = await r.json(); if (!r.ok) throw new Error(data.error ?? "Ошибка создания сессии");
      persisted = true;
      pendingCreation.current = null;
      setUncertain(false);
      setSelectedId(data.sessionId);
      setMessage("Создана отдельная тестовая сессия; live данные не затрагиваются.");
      await refreshSessions();
    } catch (e) {
      if (persisted) {
        setError("Сессия создана, но список сессий не обновился. Обновите список перед продолжением.");
        setStale(true);
        return;
      }
      const rejected = responseStatus >= 400 && responseStatus < 500;
      if (rejected) { pendingCreation.current = null; setUncertain(false); }
      else { setUncertain(true); setStale(true); }
      setError(`${rejected ? "Создание отклонено" : "Результат создания неизвестен"}: ${e instanceof Error ? e.message : "ошибка соединения"}`);
      try { await refreshSessions(); } catch { setStale(true); }
    }
    finally { mutationInFlight.current = false; setBusy(false); }
  }

  async function command(commandName: string, fields: Record<string, unknown> = {}, retry = false) {
    if (!snapshot) return;
    if (mutationInFlight.current || (pendingMutation.current && !retry) || (retry && !pendingMutation.current)) return;
    mutationInFlight.current = true;
    setBusy(true); setError(""); setMessage("");
    const mutation = retry && pendingMutation.current ? pendingMutation.current : {
      sessionId: snapshot.session.id,
      key: createFloorControlUuid(),
      body: { command: commandName, expectedRevision: snapshot.session.revision, ...fields },
    };
    pendingMutation.current = mutation;
    let responseStatus = 0;
    try {
      const r = await fetch(`/api/admin/floor-control/shadow/sessions/${mutation.sessionId}/commands`, {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": mutation.key },
        body: JSON.stringify(mutation.body),
      });
      responseStatus = r.status;
      const data = await r.json();
      if (!r.ok) {
        const error = new Error(data.error ?? "Команда не выполнена") as Error & { code?: string };
        error.code = data.code;
        throw error;
      }
      pendingMutation.current = null;
      setUncertain(false);
      setMessage(`Сохранено · версия ${data.revision}`);
      try { await refresh(mutation.sessionId); } catch { setStale(true); setError("Сервер подтвердил сохранение, но обновить экран не удалось. Повторите загрузку."); }
      void refreshSessions().catch(() => setError("Состояние сессии сохранено, но список сессий не обновился."));
    } catch (e) {
      const rejected = responseStatus >= 400 && responseStatus < 500;
      const code = e && typeof e === "object" && "code" in e ? String((e as { code?: unknown }).code ?? "") : "";
      if (rejected && code === "REVISION_CONFLICT") {
        try {
          await refresh(mutation.sessionId);
          pendingMutation.current = null;
          setUncertain(false);
          setError("Сессия изменилась. Загружено актуальное состояние; проверьте его и повторите действие.");
        } catch {
          setStale(true);
          setUncertain(true);
          setError("Версия изменилась, но актуальное состояние загрузить не удалось. Действия заблокированы; повторите загрузку.");
        }
      } else if (rejected) {
        pendingMutation.current = null;
        setUncertain(false);
        setError(`Команда отклонена: ${e instanceof Error ? e.message : "ошибка запроса"}`);
        try { await refresh(mutation.sessionId); } catch { setStale(true); }
      } else {
        setUncertain(true);
        setStale(true);
        setError(`Результат неизвестен. Повторите только эту же команду: ${e instanceof Error ? e.message : "ошибка соединения"}`);
        try { await refresh(mutation.sessionId); } catch { setStale(true); }
      }
    } finally { mutationInFlight.current = false; setBusy(false); }
  }

  const locked = snapshot?.session.status !== "active";
  const requestBlocked = busy || stale || uncertain || !online;
  const mutationBlocked = requestBlocked || locked;

  const selected = snapshot?.participants.find(p => p.id === selectedParticipant);
  const queueHead = snapshot?.queue[0];
  const balanceSuggestion = (() => {
    if (!snapshot || locked) return null;
    const open = snapshot.tables.filter(t => t.state === "open");
    const counts = open.map(table => ({
      table,
      seated: table.seats.filter(seat => seat.participant).length,
      free: table.seats.find(seat => seat.enabled && !seat.participant),
    }));
    const fullest = counts.filter(x => x.seated > 0).sort((a, b) => b.seated - a.seated)[0];
    const emptiest = counts.filter(x => x.free && x.table.id !== fullest?.table.id).sort((a, b) => a.seated - b.seated)[0];
    if (!fullest || !emptiest || fullest.seated - emptiest.seated < 2) return null;
    const participant = fullest.table.seats.find(seat => seat.participant)?.participant;
    return participant && emptiest.free ? { participant, from: fullest.table, to: emptiest.table, seat: emptiest.free.number } : null;
  })();

  if (!enabled) return <main className="mx-auto max-w-3xl p-4 sm:p-8"><p className="inline-flex rounded bg-amber-900 px-3 py-2 font-bold text-amber-100">SHADOW / TEST</p><h1 className="mt-4 text-2xl font-bold">Тестовый контроль зала</h1><p className="mt-3 rounded-xl border border-white/10 bg-zinc-900 p-4">Shadow Floor Control выключен серверной настройкой. Текущая админка работает отдельно.</p></main>;

  return <main className="mx-auto min-h-screen w-full max-w-[1600px] space-y-4 p-3 pb-12 text-zinc-100 sm:p-6">
    <LocalRoleSwitcher current="admin" />
    <header style={{ display: "flex", flexWrap: "wrap", minWidth: 0 }} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-zinc-950 p-4">
      <div><p className="inline-flex rounded bg-amber-800 px-2 py-1 text-xs font-black tracking-wider">TEST · SHADOW</p><h1 className="mt-2 text-xl font-bold sm:text-2xl">Тестовый контроль зала</h1><p className="text-sm text-zinc-400">Изолированные синтетические данные · не видны игрокам</p></div>
      <div className="grid w-full gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <a href="/admin/floor-control/shadow/staff" className="min-h-10 self-end rounded-lg border border-sky-500/40 px-3 py-2 text-sm">Операционный интерфейс персонала</a>
        <label className="text-xs">Название synthetic PKO<input value={tournamentName} maxLength={120} onChange={e => setTournamentName(e.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 px-2 text-sm"/></label>
        <label className="text-xs">Дата и время теста<input type="datetime-local" value={tournamentStartsAt} onChange={e => setTournamentStartsAt(e.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 px-2 text-sm"/></label>
        <label className="text-xs">Подготовить столов<select className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2 text-sm" value={preparedTableCount} onChange={e => setPreparedTableCount(Number(e.target.value))}>{[1,2,3,4,5].map(n => <option key={n} value={n}>{n} из 5 в зале</option>)}</select></label>
        <div className="grid grid-cols-2 gap-2"><label className="text-xs">10-местный стол<select className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2 text-sm" value={tableNumberForTen} onChange={e => setTableNumberForTen(Number(e.target.value))}>{[1,2,3,4,5].map(n => <option key={n} value={n}>{n}</option>)}</select></label><label className="text-xs">Стартовый стек<input type="number" min="0" max="1000000000" value={startingStack} onChange={e => setStartingStack(Number(e.target.value))} className="mt-1 min-h-10 w-full rounded bg-zinc-800 px-2 text-sm"/></label><button disabled={requestBlocked || !tournamentName.trim()} onClick={() => void createSession()} className="col-span-2 min-h-11 rounded-lg bg-amber-500 px-3 font-bold text-black disabled:opacity-50">Новая synthetic-сессия</button></div>
        <p className="text-xs text-zinc-400 sm:col-span-2 lg:col-span-5">Пять столов — физическая ёмкость этой тестовой схемы. Только выбранное число участвует в первичной посадке; остальные остаются закрытыми до явного включения Pit Boss. Уже посаженных игроков система не перемещает.</p>
      </div>
    </header>

    <section style={{ display: "flex", flexWrap: "wrap", minWidth: 0 }} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-zinc-900 p-3">
      <label htmlFor="shadow-session" className="text-sm font-semibold">Сессия</label>
      <select id="shadow-session" disabled={requestBlocked} className="min-h-11 min-w-0 flex-1 rounded bg-zinc-800 p-2" value={selectedId} onChange={e => { const id = e.target.value; requestVersion.current += 1; setSnapshot(null); setStale(Boolean(id)); setSelectedId(id); setSelectedParticipant(""); }}>
        <option value="">Выберите или создайте сессию</option>{sessions.map(s => <option key={s.id} value={s.id}>{new Date(s.createdAt).toLocaleString("ru-RU")} · rev {s.revision}</option>)}
      </select>
      {snapshot && <span className="rounded bg-zinc-800 px-3 py-2 text-sm">Revision {snapshot.session.revision}</span>}
      {snapshot && locked && <span role="status" className="rounded bg-zinc-800 px-3 py-2 text-sm text-zinc-300">Сессия закрыта · только просмотр</span>}
      {stale && <span role="status" className="rounded bg-red-950 px-3 py-2 text-sm text-red-200">Состояние устарело · действия заблокированы</span>}
      <button disabled={mutationBlocked || !snapshot} onClick={() => void command("add_participant")} className="min-h-11 rounded-lg border border-amber-500/60 px-3 font-semibold disabled:opacity-40">＋ Тестовый игрок</button>
      {snapshot?.session.status === "active" && <button disabled={mutationBlocked} onClick={() => { if (window.confirm("Архивировать синтетическую Shadow-сессию? После этого она станет доступна только для просмотра.")) void command("archive_session"); }} className="min-h-11 rounded-lg border border-red-500/50 px-3 text-sm text-red-200 disabled:opacity-40">Архивировать сессию</button>}
      {(stale || uncertain) && <button disabled={busy || !online} onClick={() => void refresh().catch(e => { setStale(true); setError(e.message); })} className="min-h-11 rounded border border-white/20 px-3">Повторить загрузку</button>}
      {uncertain && pendingMutation.current && <button disabled={busy || !online} onClick={() => void command("", {}, true)} className="min-h-11 rounded border border-amber-400 px-3">Повторить ту же команду</button>}
      {uncertain && pendingCreation.current && <button disabled={busy || !online} onClick={() => void createSession(true)} className="min-h-11 rounded border border-amber-400 px-3">Повторить создание сессии</button>}
    </section>

    {message && <p role="status" className="rounded-lg border border-emerald-700 bg-emerald-950 p-3 text-emerald-200">{message}</p>}
    {error && <p role="alert" className="rounded-lg border border-red-700 bg-red-950 p-3 text-red-200">{error}</p>}

    {snapshot && <>
      <section className="rounded border border-white/10 bg-zinc-900 p-3 text-sm"><b>{snapshot.session.tournamentName ?? "Название не задано"}</b><span className="ml-2 text-zinc-400">Начало: {snapshot.session.tournamentStartsAt ? new Date(snapshot.session.tournamentStartsAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" }) : "не задано"} · Подготовлено столов: {snapshot.tables.filter(table => table.state === "open").length}</span></section>
      <ShadowPrintAgentPanel snapshot={snapshot} />
      <ShadowStaffGrantPanel sessionId={snapshot.session.id} revision={snapshot.session.revision} tables={snapshot.tables.map(({ id, tableNumber }) => ({ id, tableNumber }))} />
      <section aria-label="Сводка тестового зала" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Участники", snapshot.participants.length],
          ["Пришли", snapshot.participants.filter(p => p.arrivedAt).length],
          ["Занято мест", snapshot.tables.reduce((n, table) => n + table.seats.filter(seat => seat.participant).length, 0)],
          ["Очередь FIFO", snapshot.queue.length],
        ].map(([label, value]) => <div key={label} className="rounded-xl border border-white/10 bg-zinc-900 p-3"><p className="text-xs text-zinc-400">{label}</p><p className="text-xl font-bold tabular-nums">{value}</p></div>)}
      </section>
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-bold">Карта зала · {snapshot.tables.length} столов</h2><p className="text-xs text-zinc-400">46 мест в стандартной конфигурации · до 50 на первых пяти столах</p></div><div className="flex flex-wrap gap-2"><button disabled={mutationBlocked} onClick={() => void command("add_table")} className="min-h-11 rounded-lg border border-white/20 px-3">＋ Добавить стол</button><button disabled={mutationBlocked || !balanceSuggestion} onClick={() => setShowBalance(value => !value)} className="min-h-11 rounded-lg border border-amber-500/60 px-3 disabled:opacity-40">Подсказка баланса</button></div></div>
          {showBalance && <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-sm">
            {balanceSuggestion ? <><b>Предложение · одно перемещение</b><p className="mt-1">{balanceSuggestion.participant.name}: стол {balanceSuggestion.from.tableNumber} → стол {balanceSuggestion.to.tableNumber}, место {balanceSuggestion.seat}. Ничего не меняется без подтверждения.</p><button disabled={mutationBlocked} onClick={() => { const s = balanceSuggestion; if (s && window.confirm(`Подтвердить перемещение ${s.participant.name}: стол ${s.from.tableNumber} → стол ${s.to.tableNumber}, место ${s.seat}?`)) void command("move_participant", { participantId: s.participant.id, tableId: s.to.id, seatNumber: s.seat }); }} className="mt-2 min-h-10 rounded bg-amber-400 px-3 font-semibold text-black disabled:opacity-40">Подтвердить перемещение</button></> : <p>Сейчас не найдено свободного перемещения для балансировки.</p>}
          </div>}
          <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {snapshot.tables.map(table => <article key={table.id} className={`min-w-0 rounded-xl border p-3 ${table.state === "open" ? "border-emerald-900 bg-zinc-900" : "border-zinc-700 bg-zinc-950 opacity-70"}`}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold">Стол {table.tableNumber} {table.isPermanentTen && <span className="text-xs text-amber-300">· 10 мест постоянно</span>}</h3><p className="text-xs text-zinc-400">{table.state === "open" ? "Открыт" : "Закрыт"} · {table.seats.filter(s => s.enabled).length} мест · {table.seats.filter(s => s.participant).length} занято</p></div>
                <div className="flex flex-wrap gap-2"><button disabled={mutationBlocked || table.isPermanentTen || table.seats.some(s => s.number === 10 && s.enabled)} onClick={() => void command("set_tenth_seat", { tableId: table.id, enabled: true })} className="min-h-10 rounded bg-zinc-800 px-2 text-xs">＋ 10-е место</button><button disabled={mutationBlocked || table.seats.some(s => s.participant)} onClick={() => { const closing = table.state === "open"; if (!closing || window.confirm(`Вывести пустой стол ${table.tableNumber} из зала? История сохранится, стол можно будет открыть снова.`)) void command("set_table_state", { tableId: table.id, state: closing ? "closed" : "open" }); }} className="min-h-10 rounded bg-zinc-800 px-2 text-xs">{table.state === "open" ? "Убрать пустой стол" : "Открыть стол"}</button></div>
              </div>
              {!table.isPermanentTen && table.seats.some(s => s.number === 10 && s.enabled) && <button disabled={mutationBlocked || table.seats.some(s => s.number === 10 && s.participant)} onClick={() => void command("set_tenth_seat", { tableId: table.id, enabled: false })} className="mb-2 min-h-9 rounded border border-white/10 px-2 text-xs">Отключить свободное 10-е место</button>}
              <div className="grid min-h-[220px] grid-cols-5 grid-rows-3 items-center gap-1 rounded-[48%] border border-emerald-900 bg-[radial-gradient(ellipse_at_center,#14532d_0%,#052e16_72%,#18181b_73%)] p-2 sm:gap-2">
                {table.seats.filter(s => s.number <= 9 || s.enabled).map(seat => <button key={seat.number} data-testid={`shadow-seat-${table.tableNumber}-${seat.number}`} style={seatGridPosition(seat.number)} aria-label={`Стол ${table.tableNumber}, место ${seat.number}: ${seat.participant?.name ?? (seat.enabled ? "свободно" : "выключено")}`} disabled={mutationBlocked || table.state !== "open" || !seat.enabled || (!seat.participant && (!selected || !selected.arrivedAt)) || (!!selected && selected.state === "queued") || (!!seat.participant && selected?.state !== "seated")} onClick={() => {
                  if (!snapshot || !selected) return;
                  if (seat.participant && seat.participant.id === selected.id) return;
                  if (seat.participant) void command("swap_participants", { participantA: selected.id, participantB: seat.participant.id });
                  else if (selected.state === "seated") void command("move_participant", { participantId: selected.id, tableId: table.id, seatNumber: seat.number });
                  else void command("seat_participant", { participantId: selected.id, tableId: table.id, seatNumber: seat.number });
                }} className={`min-h-[48px] min-w-0 rounded-lg border p-1 text-center text-[10px] sm:p-2 sm:text-xs ${seat.participant ? "border-amber-500 bg-amber-950 text-amber-100" : "border-white/20 bg-zinc-800 text-zinc-100"} disabled:cursor-not-allowed disabled:opacity-70`}>
                  <span className="block font-bold">Место {seat.number}</span><span className="block truncate">{seat.participant?.name ?? (seat.enabled ? "Свободно" : "Выключено")}</span>
                </button>)}
              </div>
            </article>)}
          </div>
        </div>

        <aside className="min-w-0 space-y-4">
          <section className="rounded-xl border border-white/10 bg-zinc-900 p-3"><h2 className="font-bold">Физическая очередь · FIFO</h2>{queueHead ? <p className="mt-2 rounded bg-amber-950 p-3 text-sm">Следующий: <b>#{queueHead.queueNumber}</b> {queueHead.displayName} · позиция {queueHead.position}</p> : <p className="mt-2 text-sm text-zinc-400">Очередь пуста</p>}
            {queueHead && <div className="mt-2 flex flex-wrap gap-2"><select aria-label="Стол и место для следующего игрока" id="next-seat" disabled={mutationBlocked} value={nextSeat} onChange={e => setNextSeat(e.target.value)} className="min-h-10 rounded bg-zinc-800 p-2">{snapshot.tables.flatMap(t => t.state === "open" ? t.seats.filter(s => s.enabled && !s.participant).map(s => <option key={`${t.id}:${s.number}`} value={`${t.id}:${s.number}`}>Стол {t.tableNumber} · место {s.number}</option>) : [])}</select><button disabled={mutationBlocked || !nextSeat} onClick={() => { const [tableId, seatNumber] = nextSeat.split(":"); if (tableId) void command("seat_next", { tableId, seatNumber: Number(seatNumber) }); }} className="min-h-10 rounded bg-emerald-700 px-3 font-semibold">Посадить следующего из очереди</button></div>}
            <ol className="mt-3 space-y-2">{snapshot.queue.map(q => <li key={q.participantId} className={`rounded p-2 text-sm ${q.position === 1 ? "bg-amber-950" : "bg-zinc-800"}`}>Ticket #{q.queueNumber} · позиция {q.position} · {q.displayName}</li>)}</ol>
          </section>
          <section className="rounded-xl border border-white/10 bg-zinc-900 p-3"><h2 className="font-bold">Тестовые участники</h2>{snapshot.participants.length === 0 && <p className="mt-2 text-sm text-zinc-400">Добавьте synthetic participant.</p>}<ul className="mt-2 max-h-[34vh] space-y-2 overflow-y-auto">{snapshot.participants.map(p => <li key={p.id} data-testid={`shadow-participant-${p.number}`} className={`rounded-lg border p-2 ${selectedParticipant === p.id ? "border-amber-400 bg-zinc-800" : "border-white/10 bg-zinc-950"}`}>
              <button disabled={mutationBlocked} onClick={() => setSelectedParticipant(selectedParticipant === p.id ? "" : p.id)} className="min-h-10 w-full text-left"><b>{p.name}</b><span className="block text-xs text-zinc-400">{p.arrivedAt ? "Приход отмечен" : "Ещё не пришёл"} · {p.state === "queued" ? `Ticket #${p.queueNumber} · очередь` : p.state === "seated" ? `Стол ${snapshot.tables.find(t => t.id === p.tableId)?.tableNumber ?? "?"} · место ${p.seatNumber}` : "Без места"}</span></button>
              <div className="mt-2 flex flex-wrap gap-2">{!p.arrivedAt && <button disabled={mutationBlocked} onClick={() => void command("simulate_arrival", { participantId: p.id })} className="min-h-9 rounded bg-zinc-800 px-2 text-xs">Симулировать приход</button>}{p.arrivedAt && p.state === "unseated" && <button disabled={mutationBlocked} onClick={() => void command("queue_participant", { participantId: p.id })} className="min-h-9 rounded bg-zinc-800 px-2 text-xs">В физическую очередь</button>}{p.state === "seated" && <button disabled={mutationBlocked} onClick={() => void command("release_seat", { participantId: p.id })} className="min-h-9 rounded bg-zinc-800 px-2 text-xs">Освободить место</button>}</div>
            </li>)}</ul><p className="mt-2 text-xs text-zinc-500">Выберите игрока, затем свободное место для посадки/пересадки или занятого игрока для swap. Очередь можно посадить только кнопкой «Предложить посадку следующего».</p></section>
          <section className="rounded-xl border border-white/10 bg-zinc-900 p-3"><h2 className="font-bold">История действий · последние 100</h2><ol className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-zinc-300">{snapshot.events.slice().reverse().map(e => <li key={e.sequence} className="border-b border-white/5 py-1"><span className="mr-2 text-zinc-500">#{e.sequence} · {new Date(e.createdAt).toLocaleTimeString("ru-RU")}</span>{describeShadowEvent(e, snapshot)}</li>)}</ol></section>
        </aside>
      </section>
      <footer className="text-xs text-zinc-500">Только тестовые данные · онлайн-режим · при потере связи действие не ставится в очередь · игрокам эта сессия не публикуется</footer>
    </>}
  </main>;
}

function describeShadowEvent(event: Snapshot["events"][number], snapshot: Snapshot): string {
  const payload = event.payload;
  const result = payload.result && typeof payload.result === "object" ? payload.result as Record<string, unknown> : {};
  const participants = new Map(snapshot.participants.map(participant => [participant.id, participant.name]));
  const tables = new Map(snapshot.tables.map(table => [table.id, table.tableNumber]));
  const player = (id: unknown) => typeof id === "string" ? participants.get(id) ?? "тестовый участник" : "тестовый участник";
  const table = (id: unknown) => typeof id === "string" ? tables.get(id) : undefined;
  const seat = typeof result.seatNumber === "number" ? result.seatNumber : typeof payload.seatNumber === "number" ? payload.seatNumber : undefined;
  const destinationTable = table(result.tableId ?? payload.tableId);
  const seatAt = destinationTable && seat ? " · стол " + destinationTable + ", место " + seat : "";

  switch (event.command) {
    case "create_session": return "Создана синтетическая сессия";
    case "participant_created": return "Добавлен участник: " + String(result.displayName ?? "тестовый участник");
    case "arrival_simulated": return "Приход отмечен: " + player(payload.participantId);
    case "participant_queued": return "В очередь добавлен " + player(payload.participantId) + " · билет №" + String(result.queueNumber ?? "—");
    case "participant_seated": return "Посажен " + player(payload.participantId) + seatAt;
    case "queue_head_seated": return "Посажен следующий из очереди: " + player(result.participantId) + seatAt;
    case "participant_moved": {
      const from = result.from && typeof result.from === "object" ? result.from as Record<string, unknown> : {};
      const fromTable = table(from.tableId);
      const origin = fromTable ? "стол " + fromTable + ", место " + String(from.seatNumber) : "прежнее место";
      return "Пересажен " + player(payload.participantId) + ": " + origin + " → " + (seatAt ? seatAt.slice(3) : "новое место");
    }
    case "participants_swapped": return "Обмен местами: " + player(payload.participantA) + " ↔ " + player(payload.participantB);
    case "seat_released": return "Освобождено место: " + player(payload.participantId);
    case "table_state_changed": return (payload.state === "closed" ? "Стол закрыт" : "Стол открыт") + (table(payload.tableId) ? " · стол " + table(payload.tableId) : "");
    case "table_added": return "Добавлен стол " + String(result.tableNumber ?? "");
    case "tenth_seat_changed": return (payload.enabled === true ? "Включено" : "Выключено") + " 10-е место" + (table(payload.tableId) ? " · стол " + table(payload.tableId) : "");
    case "session_archived": return "Синтетическая сессия архивирована";
    default: return "Действие в синтетической сессии";
  }
}

function seatGridPosition(number: number): CSSProperties {
  const positions: Record<number, { gridRow: number; gridColumn: number }> = {
    1: { gridRow: 1, gridColumn: 2 }, 2: { gridRow: 1, gridColumn: 3 }, 3: { gridRow: 1, gridColumn: 4 },
    4: { gridRow: 2, gridColumn: 5 }, 5: { gridRow: 3, gridColumn: 4 }, 6: { gridRow: 3, gridColumn: 3 },
    7: { gridRow: 3, gridColumn: 2 }, 8: { gridRow: 2, gridColumn: 1 }, 9: { gridRow: 2, gridColumn: 2 },
    10: { gridRow: 2, gridColumn: 4 },
  };
  return positions[number] ?? {};
}
