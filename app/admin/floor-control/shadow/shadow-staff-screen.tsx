"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFloorControlUuid } from "@/lib/floor-control-uuid";
import { SyntheticPkoPanel } from "./synthetic-pko-panel";
import { ShadowPrintAgentPanel } from "./floor-print-agent-panel";
import { LocalRoleSwitcher } from "./local-role-switcher";
type Session = { id: string; createdAt: string; revision: number; status: string; capabilities: string[] };
type Snapshot = { session: { id: string; status: string; phase: "pre_start" | "running"; revision: number }; tables: Array<{ id: string; tableNumber: number; state: string; seats: Array<{ number: number; enabled: boolean; participant: { id: string; name: string } | null }> }>; participants: Array<{ id: string; number: number; name: string; arrivedAt: string | null; state: string; tableId: string | null; seatNumber: number | null; queueNumber: number | null }>; queue: Array<{ participantId: string; participantNumber: number; displayName: string; queueNumber: number; position: number }>; events: Array<{ sequence: number; command: string; payload: Record<string, unknown>; createdAt: string }> };
type MovePlanEntry = { participantId: string; tableId: string; seatNumber: number };
type MovePlanGroup = { id: string; title: string; moves: MovePlanEntry[] };
const commandLabel: Record<string, string> = {
  create_session: "Создана синтетическая сессия", participant_created: "Добавлен синтетический участник",
  arrival_simulated: "Отмечен приход", participant_queued: "Добавлен в FIFO очередь", player_admitted: "Принят и посажен / поставлен в очередь", running_player_admitted: "Допущен во время игры", play_started: "Игра началась",
  participant_seated: "Участник посажен", queue_head_seated: "Следующий FIFO участник посажен",
  participant_moved: "Участник пересажен", participants_swapped: "Участники обменялись местами", participants_repositioned: "Подтверждён план пересадок",
  seat_released: "Место освобождено", table_added: "Добавлен синтетический стол",
  table_state_changed: "Изменён статус стола", tenth_seat_changed: "Изменена вместимость стола",
  session_archived: "Сессия архивирована",
};

export function ShadowStaffScreen({ initialSessions }: { initialSessions: Session[] }) {
  const [sessions, setSessions] = useState(initialSessions);
  const [selectedId, setSelectedId] = useState(initialSessions[0]?.id ?? "");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [capabilities, setCapabilities] = useState<string[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState("");
  const [draggedPlayer, setDraggedPlayer] = useState("");
  const [autoPrintState, setAutoPrintState] = useState({ enabled: false, ready: false });
  const [selectedSeat, setSelectedSeat] = useState("");
  const [playerSearch, setPlayerSearch] = useState("");
  const [blindPositionConfirmed, setBlindPositionConfirmed] = useState(false);
  const [planningMoves, setPlanningMoves] = useState(false);
  const [movePlan, setMovePlan] = useState<MovePlanGroup[]>([]);
  const [movePlanBlindConfirmed, setMovePlanBlindConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [online, setOnline] = useState(true);
  const pendingCommand = useRef<{ sessionId: string; key: string; body: Record<string, unknown> } | null>(null);
  const requestId = useRef(0);
  const snapshotRef = useRef<Snapshot | null>(null);
  const touchDragPlayer = useRef("");
  const suppressSeatClickUntil = useRef(0);
  snapshotRef.current = snapshot;
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const isPitBoss = capabilities.includes("pit_boss");
  const isFrontDesk = capabilities.includes("front_desk");
  const canAdmit = isFrontDesk || isPitBoss;
  const queueHead = snapshot?.queue[0];
  const refresh = useCallback(async (id = selectedId) => {
    if (!id) return null;
    const request = ++requestId.current;
    const [sessionResponse, sessionsResponse] = await Promise.all([fetch(`/api/admin/floor-control/shadow/staff/sessions/${id}`, { cache: "no-store" }), fetch("/api/admin/floor-control/shadow/staff/sessions", { cache: "no-store" })]);
    const [sessionData, listData] = await Promise.all([sessionResponse.json(), sessionsResponse.json()]);
    if (!sessionResponse.ok) throw new Error(sessionData.error || "Не удалось загрузить сессию");
    const current = snapshotRef.current;
    if (request !== requestId.current || current?.session.id === id && current.session.revision > sessionData.session.revision) return null;
    setSnapshot(sessionData); setCapabilities(sessionData.capabilities || []); setSessions(listData.sessions || []); setStale(false);
    return sessionData as Snapshot;
  }, [selectedId]);
  const refreshAfterPko = useCallback(async (revision: number) => {
    const current = snapshotRef.current;
    if (current) setSnapshot({ ...current, session: { ...current.session, revision: Math.max(current.session.revision, revision) } });
    setStale(true);
    try { await refresh(); }
    catch { setStale(true); setError("Событие PKO сохранено, но состояние зала не обновилось. Новые команды заблокированы до обновления."); }
  }, [refresh]);
  useEffect(() => { if (selectedId) void refresh(selectedId).catch(e => { setStale(true); setError(e.message); }); }, [selectedId, refresh]);
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("sessionId");
    if (requested && initialSessions.some(session => session.id === requested)) setSelectedId(requested);
  }, [initialSessions]);
  useEffect(() => {
    if (!selectedId) return;
    const timer = window.setInterval(() => { if (navigator.onLine) void refresh(selectedId).catch(() => setStale(true)); }, 2500);
    return () => window.clearInterval(timer);
  }, [selectedId, refresh]);
  useEffect(() => {
    const markOffline = () => { setOnline(false); setStale(true); };
    const reconnect = () => { setOnline(true); if (selectedId) void refresh(selectedId).catch(e => { setStale(true); setError(e.message); }); };
    setOnline(navigator.onLine);
    window.addEventListener("offline", markOffline); window.addEventListener("online", reconnect);
    return () => { window.removeEventListener("offline", markOffline); window.removeEventListener("online", reconnect); };
  }, [selectedId, refresh]);
  const freeSeatOptions = useMemo(() => snapshot?.tables.flatMap(table => table.state === "open" ? table.seats.filter(seat => seat.enabled && !seat.participant).map(seat => ({ value: `${table.id}:${seat.number}`, label: `Стол ${table.tableNumber} · место ${seat.number}` })) : []) ?? [], [snapshot]);
  const visibleParticipants = useMemo(() => snapshot?.participants.filter(player => player.name.toLocaleLowerCase("ru-RU").includes(playerSearch.trim().toLocaleLowerCase("ru-RU"))) ?? [], [snapshot, playerSearch]);
  async function command(name: string, fields: Record<string, unknown> = {}, retry = false): Promise<boolean> {
    const current = snapshotRef.current;
    const pending = pendingCommand.current;
    if (!current || busy || !online || stale || (pending && !retry) || (retry && !pending)) return false;
    setBusy(true); setError(""); setMessage("");
    const mutation = retry && pending ? pending : { sessionId: current.session.id, key: createFloorControlUuid(), body: { command: name, expectedRevision: current.session.revision, ...fields } };
    pendingCommand.current = mutation;
    let status = 0;
    try {
      const response = await fetch(`/api/admin/floor-control/shadow/staff/sessions/${mutation.sessionId}/commands`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": mutation.key }, body: JSON.stringify(mutation.body) });
      status = response.status;
      const data = await response.json();
      if (!response.ok) {
        const failure = new Error(data.error || "Команда не сохранена") as Error & { code?: string };
        failure.code = data.code; throw failure;
      }
      pendingCommand.current = null; setUncertain(false);
      setMessage(`Сохранено · версия ${data.revision}`);
      try { await refresh(mutation.sessionId); } catch { setStale(true); setError("Сервер подтвердил запись, но экран не обновился. Загрузите состояние перед следующей командой."); }
      return true;
    } catch (e) {
      const rejected = status >= 400 && status < 500;
      const code = e && typeof e === "object" && "code" in e ? String((e as { code?: unknown }).code ?? "") : "";
      if (rejected && code === "REVISION_CONFLICT") {
        try { await refresh(mutation.sessionId); pendingCommand.current = null; setUncertain(false); if (name === "batch_move_plan") setMovePlan([]); setError("Состояние изменилось. Загружена актуальная версия; проверьте зал и составьте план заново."); }
        catch { setStale(true); setUncertain(true); setError("Версия изменилась, но серверное состояние не загрузилось. Действия заблокированы; повторите загрузку или ту же команду."); }
      } else if (rejected) {
        pendingCommand.current = null; setUncertain(false); setError(`Команда отклонена: ${e instanceof Error ? e.message : "ошибка запроса"}`);
        try { await refresh(mutation.sessionId); } catch { setStale(true); }
      } else {
        setUncertain(true); setStale(true); setError(`Результат неизвестен. Заблокированы новые команды. Повторите только исходную команду: ${e instanceof Error ? e.message : "ошибка соединения"}`);
        try { await refresh(mutation.sessionId); } catch { setStale(true); }
      }
      return false;
    } finally { setBusy(false); }
  }
  const mutationBlocked = busy || stale || uncertain || !online || snapshot?.session.status !== "active";
  function moveOrSwapPlayer(participantId: string, seat: { number: number; participant: { id: string; name: string } | null; tableId?: string }, tableId: string, tableNumber: number) {
    if (!isPitBoss || mutationBlocked || participantId === seat.participant?.id) return;
    const source = snapshot?.participants.find(item => item.id === participantId);
    if (!source?.tableId || source.seatNumber === null) return;
    const moves: MovePlanEntry[] = [{ participantId, tableId, seatNumber: seat.number }];
    const title = seat.participant
      ? `Обмен: ${source.name} ↔ ${seat.participant.name}`
      : `Пересадка: ${source.name} · стол ${snapshot?.tables.find(item => item.id === source.tableId)?.tableNumber} → ${tableNumber}, место ${seat.number}`;
    if (seat.participant) {
      moves.push({ participantId: seat.participant.id, tableId: source.tableId, seatNumber: source.seatNumber });
    }
    const group = { id: createFloorControlUuid(), title, moves };
    setMovePlan(current => planningMoves ? [...current, group] : [group]);
    setMovePlanBlindConfirmed(false);
    setSelectedPlayer("");
    setDraggedPlayer("");
    touchDragPlayer.current = "";
  }
  async function confirmMovePlan() {
    const moves = movePlan.flatMap(group => group.moves);
    if (!moves.length || (snapshot?.session.phase === "running" && !movePlanBlindConfirmed)) return;
    if (await command("batch_move_plan", { moves, blindPositionConfirmed: movePlanBlindConfirmed })) {
      setMovePlan([]); setPlanningMoves(false); setMovePlanBlindConfirmed(false);
    }
  }
  useEffect(() => {
    const finishTouchMove = (event: TouchEvent) => {
      const sourceId = touchDragPlayer.current;
      touchDragPlayer.current = "";
      const touch = event.changedTouches[0];
      if (!sourceId || !touch) return;
      const target = document.elementFromPoint(touch.clientX, touch.clientY)?.closest<HTMLElement>("[data-shadow-seat]");
      const value = target?.dataset.shadowSeat;
      if (!value) return;
      const [tableId, numberText] = value.split(":");
      const table = snapshotRef.current?.tables.find(item => item.id === tableId);
      const seat = table?.seats.find(item => item.number === Number(numberText));
      if (table && seat && seat.participant?.id !== sourceId) {
        event.preventDefault();
        suppressSeatClickUntil.current = Date.now() + 500;
        moveOrSwapPlayer(sourceId, seat, table.id, table.tableNumber);
      }
    };
    document.addEventListener("touchend", finishTouchMove, { passive: false });
    return () => document.removeEventListener("touchend", finishTouchMove);
  });
  if (!sessions.length) return <main className="mx-auto max-w-5xl space-y-4 p-4 text-zinc-100"><p className="inline-flex rounded bg-amber-800 px-2 py-1 text-xs font-black">TEST · SHADOW</p><h1 className="text-2xl font-bold">Front Desk / Pit Boss</h1><p className="rounded border border-white/10 bg-zinc-900 p-4">Нет активных синтетических сессий с выданным вам временным доступом. Попросите Super Admin создать Shadow-сессию и назначить роль.</p></main>;
  const balance = (() => { const tables = snapshot?.tables.filter(t => t.state === "open") ?? []; const counts = tables.map(t => ({ table: t, occupied: t.seats.filter(s => s.participant).length, free: t.seats.find(s => s.enabled && !s.participant) })); const fullest = counts.filter(x => x.occupied).sort((a,b) => b.occupied-a.occupied)[0]; const emptiest = counts.filter(x => x.free && x.table.id !== fullest?.table.id).sort((a,b) => a.occupied-b.occupied)[0]; if (!fullest || !emptiest || fullest.occupied - emptiest.occupied < 2) return null; const participant = fullest.table.seats.find(s => s.participant)?.participant; return participant && emptiest.free ? { participant, from: fullest.table, to: emptiest.table, seat: emptiest.free.number } : null; })();
  const planMoveLabel = (move: MovePlanEntry) => {
    const person = snapshot?.participants.find(item => item.id === move.participantId);
    const fromTable = snapshot?.tables.find(table => table.id === person?.tableId)?.tableNumber;
    const toTable = snapshot?.tables.find(table => table.id === move.tableId)?.tableNumber;
    return `${person?.name ?? "Игрок"}: стол ${fromTable ?? "?"}, место ${person?.seatNumber ?? "?"} → стол ${toTable ?? "?"}, место ${move.seatNumber}`;
  };
  const participantList = snapshot && <section className="min-w-0 rounded-xl border border-white/10 bg-zinc-900 p-3" aria-label="Участники и приход">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Предварительная запись · приём</h2><span className="text-xs text-zinc-400">{visibleParticipants.length} из {snapshot.participants.length}</span></div>
    <p className="mt-1 text-xs text-zinc-400">При выключенной автопечати билет можно отдельно отправить кнопкой «Напечатать» в соседнем списке билетов. Передача в CUPS не подтверждает выход бумаги.</p>
    <label className="mt-2 block text-sm">Поиск по нику<input value={playerSearch} onChange={e=>setPlayerSearch(e.target.value)} placeholder="Начните вводить ник" className="mt-1 min-h-11 w-full rounded border border-white/10 bg-zinc-800 px-3" /></label>
    <ul className="mt-2 max-h-[42vh] space-y-2 overflow-y-auto">{visibleParticipants.map(p=><li key={p.id} data-testid={`staff-participant-${p.number}`} className={`min-w-0 rounded border p-2 ${selectedPlayer===p.id?"border-amber-400":"border-white/10"}`}>
      <button onClick={()=>setSelectedPlayer(selectedPlayer===p.id?"":p.id)} className="min-h-10 w-full min-w-0 text-left"><b className="break-words">{p.name}</b><span className="block text-xs text-zinc-400">{p.arrivedAt?"Пришёл":"Предварительная запись"} · {p.state==="queued"?`FIFO #${p.queueNumber}`:p.state==="seated"?`стол ${snapshot.tables.find(t=>t.id===p.tableId)?.tableNumber} · место ${p.seatNumber}`:"без места"}</span></button>
      <div className="mt-2 flex flex-wrap gap-2">{!p.arrivedAt&&canAdmit&&snapshot.session.phase==="pre_start"&&<button data-testid={`admit-player-${p.number}`} disabled={mutationBlocked} onClick={()=>void command("admit_player",{participantId:p.id})} className="min-h-11 rounded bg-emerald-700 px-3 text-sm font-bold disabled:opacity-40">{autoPrintState.enabled&&autoPrintState.ready?"Принять, посадить и распечатать":"Принять и посадить"}</button>}
      {!p.arrivedAt&&snapshot.session.phase==="running"&&isFrontDesk&&!isPitBoss&&<span className="self-center text-sm text-amber-200">Игра уже идёт · вызовите Pit Boss для проверки позиции</span>}
      {!p.arrivedAt&&snapshot.session.phase==="running"&&isPitBoss&&<><select aria-label={`Место позднего допуска для ${p.name}`} value={selectedSeat} onChange={e=>setSelectedSeat(e.target.value)} className="min-h-10 rounded bg-zinc-800 p-2"><option value="">Выберите место</option>{freeSeatOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={blindPositionConfirmed} onChange={e=>setBlindPositionConfirmed(e.target.checked)} />Проверил: не между SB и кнопкой</label><button data-testid={`admit-running-${p.number}`} disabled={mutationBlocked||!selectedSeat||!blindPositionConfirmed||snapshot.queue.length>0} onClick={()=>{const [tableId,seat]=selectedSeat.split(":");void command("admit_running_player",{participantId:p.id,tableId,seatNumber:Number(seat),blindPositionConfirmed});setBlindPositionConfirmed(false);}} className="min-h-11 rounded bg-amber-700 px-3 text-sm font-bold disabled:opacity-40">Поздний допуск на место</button>{(snapshot.queue.length>0||freeSeatOptions.length===0)&&<button disabled={mutationBlocked} onClick={()=>void command("admit_running_player",{participantId:p.id,blindPositionConfirmed:false})} className="min-h-11 rounded bg-zinc-700 px-3 text-sm">Добавить в конец FIFO</button>}</>}
      {p.arrivedAt&&p.state==="unseated"&&<><span className="self-center text-xs text-amber-200">{freeSeatOptions.length?"Ручная рассадка":"Свободных мест нет · игрок ожидает FIFO"}</span>{freeSeatOptions.length>0&&<select aria-label={`Место для ${p.name}`} value={selectedSeat} onChange={e=>setSelectedSeat(e.target.value)} className="min-h-9 max-w-full rounded bg-zinc-800 p-1 text-xs"><option value="">Место</option>{freeSeatOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>}<button disabled={mutationBlocked||!selectedSeat} onClick={()=>{const [tableId,seat]=selectedSeat.split(":");void command("seat_participant",{participantId:p.id,tableId,seatNumber:Number(seat)});}} className="min-h-9 rounded bg-emerald-800 px-2 text-xs disabled:opacity-40">Посадить вручную</button></>}
      {p.state==="seated"&&isPitBoss&&<button disabled={mutationBlocked} onClick={()=>void command("release_seat",{participantId:p.id})} className="min-h-9 rounded bg-zinc-800 px-2 text-xs">Освободить место</button>}</div>
    </li>)}</ul>
  </section>;
  return <main className="mx-auto w-full min-w-0 max-w-[1600px] space-y-4 overflow-x-clip p-3 text-zinc-100 sm:p-6">
    <LocalRoleSwitcher current={isFrontDesk ? "frontdesk" : "pitboss"} />
    <header className="flex min-w-0 flex-wrap items-end justify-between gap-3"><div className="min-w-0"><p className="inline-flex rounded bg-amber-800 px-2 py-1 text-xs font-black">TEST · SHADOW</p><h1 className="mt-2 text-2xl font-bold">{isFrontDesk?"Приём игроков":"Pit Boss · управление залом"}</h1><p className="text-sm text-zinc-400">Изолированная тренировочная сессия · реальные турниры не изменяются</p></div><label className="min-w-0 text-sm">Сессия<select value={selectedId} onChange={e => { if (pendingCommand.current) return; requestId.current += 1; setSnapshot(null); setStale(true); setSelectedId(e.target.value); }} className="mt-1 min-h-11 w-full rounded bg-zinc-800 p-2 sm:w-96">{sessions.map(s => <option key={s.id} value={s.id}>{new Date(s.createdAt).toLocaleString("ru-RU")} · {s.capabilities.join(" / ")}</option>)}</select></label></header>
    {(!online || stale) && <p role="status" className="rounded border border-amber-700 bg-amber-950 p-3">{!online ? "Нет сети: команды заблокированы." : "Состояние устарело: команды заблокированы до обновления."} <button disabled={!online || busy} onClick={() => void refresh().catch(e => { setStale(true); setError(e.message); })} className="ml-2 underline">Обновить</button></p>}
    {uncertain && pendingCommand.current && <button disabled={busy || !online} onClick={() => void command("", {}, true)} className="min-h-10 rounded border border-amber-400 px-3">Повторить ту же операцию</button>}
    {message && <p role="status" className="rounded border border-emerald-700 bg-emerald-950 p-3">{message}</p>}{error && <p role="alert" className="rounded border border-red-700 bg-red-950 p-3">{error}</p>}
    {snapshot && <>
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Игроки",snapshot.participants.length],["Пришли",snapshot.participants.filter(p=>p.arrivedAt).length],["Занято",snapshot.tables.reduce((n,t)=>n+t.seats.filter(s=>s.participant).length,0)],["Очередь FIFO",snapshot.queue.length]].map(([label,value])=><div key={String(label)} className="rounded border border-white/10 bg-zinc-900 p-3"><span className="text-xs text-zinc-400">{label}</span><b className="block text-xl">{value}</b></div>)}</section>
      {isPitBoss && snapshot.session.phase==="pre_start"&&<section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-zinc-900 p-3"><div><b>Регистрация до начала игры</b><p className="text-xs text-zinc-400">Приём автоматически распределяет по подготовленному пулу случайных мест с балансом столов.</p></div><button disabled={mutationBlocked} onClick={()=>window.confirm("Отметить начало игры? После этого поздний допуск потребует подтверждения Pit Boss по позиции относительно блайндов и кнопки.")&&void command("start_play")} className="min-h-11 rounded bg-amber-500 px-4 font-bold text-black">Начать игру</button></section>}
      {isPitBoss && <SyntheticPkoPanel sessionId={snapshot.session.id} revision={snapshot.session.revision} sessionStatus={snapshot.session.status} participants={snapshot.participants} enabled onSessionChanged={refreshAfterPko} />}
      {isFrontDesk && <div className="space-y-3">{participantList}<ShadowPrintAgentPanel snapshot={snapshot} onAutoPrintStatus={setAutoPrintState}/></div>}
      {queueHead && <section className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/40 p-3"><div className="min-w-0"><b className="break-words">Следующий в FIFO: #{queueHead.queueNumber} · {queueHead.displayName}</b><p className="text-xs text-zinc-300">Очередь используется только при отсутствии свободных мест. Посадка из неё сохраняет порядок.</p></div><div className="flex min-w-0 flex-1 flex-wrap gap-2"><select aria-label="Свободное место для очереди" value={selectedSeat} onChange={e=>setSelectedSeat(e.target.value)} className="min-h-10 min-w-0 max-w-full flex-1 rounded bg-zinc-800 p-2"><option value="">Выберите место</option>{freeSeatOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>{snapshot.session.phase==="running"&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={blindPositionConfirmed} onChange={e=>setBlindPositionConfirmed(e.target.checked)} />Pit Boss проверил позицию относительно SB и кнопки</label>}<button disabled={mutationBlocked||!selectedSeat||snapshot.session.phase==="running"&&(!isPitBoss||!blindPositionConfirmed)} onClick={()=>{const [tableId,seat]=selectedSeat.split(":");if(window.confirm(`Посадить #${queueHead.queueNumber} ${queueHead.displayName} на выбранное место?`))void command("seat_next",{tableId,seatNumber:Number(seat),blindPositionConfirmed});}} className="min-h-10 max-w-full rounded bg-emerald-700 px-3 disabled:opacity-40">Посадить следующего</button></div></section>}
      <div className={`grid min-w-0 gap-4 ${isFrontDesk ? "xl:grid-cols-1" : "xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,.7fr)]"}`}>
        <section className={`min-w-0 space-y-3 ${isFrontDesk?"order-2":""}`}><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">Карта зала · {snapshot.tables.length} столов</h2><p className="text-xs text-zinc-400">Случайные места в равномерно загружаемом пуле подготовленных столов</p></div>{isPitBoss && <button disabled={mutationBlocked} onClick={()=>void command("add_table")} className="min-h-10 rounded border border-amber-500/50 px-3">Добавить стол</button>}</div>
          {balance && isPitBoss && <div className="min-w-0 rounded border border-amber-500/30 bg-zinc-900 p-3"><b>Предложение по числу игроков</b><p className="break-words">{balance.participant.name}: стол {balance.from.tableNumber} → стол {balance.to.tableNumber}, место {balance.seat}</p><p className="text-xs text-amber-200">Это только черновик. Система не знает позиции блайндов; Pit Boss сверяет позицию с дилером. Игра не перемещается автоматически.</p><button disabled={mutationBlocked} onClick={()=>{setMovePlan([{id:createFloorControlUuid(),title:`Балансировка: ${balance.participant.name}`,moves:[{participantId:balance.participant.id,tableId:balance.to.id,seatNumber:balance.seat}]}]);setMovePlanBlindConfirmed(false);}} className="mt-2 min-h-10 rounded bg-amber-500 px-3 font-semibold text-black">Добавить в план</button></div>}
          {isPitBoss && selectedPlayer && <p role="status" className="rounded border border-amber-500/40 bg-amber-950/30 p-2 text-sm">Выбран игрок: <b>{snapshot.participants.find(p=>p.id===selectedPlayer)?.name ?? "игрок"}</b>. Нажмите свободное место для пересадки или занятое место для обмена. <button className="ml-2 underline" onClick={()=>{setSelectedPlayer("");setDraggedPlayer("");}}>Отмена</button></p>}
          {isPitBoss && <section className="rounded border border-sky-700/40 bg-sky-950/30 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><b>План пересадок</b><p className="text-xs text-sky-100">Выберите игрока, затем свободное место или занятого игрока для обмена. План применяется одной транзакцией.</p></div><button disabled={mutationBlocked} onClick={()=>{setPlanningMoves(value=>!value);setMovePlan([]);setMovePlanBlindConfirmed(false);setSelectedPlayer("");}} className="min-h-10 rounded border border-sky-400/50 px-3">{planningMoves?"Выйти из планирования":"Включить планирование"}</button></div>
            {movePlan.length>0&&<div className="mt-3 space-y-2" aria-label="Предпросмотр пересадок"><b>{planningMoves?`Черновик · ${movePlan.length} операций`:"Предпросмотр изменения"}</b>{movePlan.map(group=><article key={group.id} className="flex flex-wrap items-start justify-between gap-2 rounded bg-zinc-900 p-2"><div className="min-w-0"><b>{group.title}</b><ul className="mt-1 space-y-1 text-xs text-zinc-300">{group.moves.map(move=><li key={move.participantId}>{planMoveLabel(move)}</li>)}</ul></div><button disabled={busy} onClick={()=>setMovePlan(current=>current.filter(item=>item.id!==group.id))} className="min-h-9 rounded border border-white/20 px-2 text-xs">Убрать</button></article>)}
              {snapshot.session.phase==="running"&&<label className="flex items-start gap-2 text-sm text-amber-100"><input type="checkbox" checked={movePlanBlindConfirmed} onChange={event=>setMovePlanBlindConfirmed(event.target.checked)} className="mt-1"/>Pit Boss проверил допустимость каждой позиции по блайндам и кнопке с дилером</label>}
              <div className="flex flex-wrap gap-2"><button disabled={mutationBlocked||snapshot.session.phase==="running"&&!movePlanBlindConfirmed} onClick={()=>void confirmMovePlan()} className="min-h-11 rounded bg-emerald-700 px-4 font-bold">Подтвердить весь план · {movePlan.flatMap(group=>group.moves).length} перемещений</button><button disabled={busy} onClick={()=>{setMovePlan([]);setMovePlanBlindConfirmed(false);}} className="min-h-11 rounded border border-white/20 px-3">Очистить план</button></div>
            </div>}
          </section>}
          <div className="grid min-w-0 gap-3 md:grid-cols-2">{snapshot.tables.map(table=><article key={table.id} className={`min-w-0 rounded-xl border p-3 ${table.state === "open" ? "border-emerald-700/50 bg-zinc-900" : "border-white/10 bg-zinc-950 opacity-75"}`}><div className="flex min-w-0 flex-wrap items-center justify-between gap-2"><div className="min-w-0"><b>Стол {table.tableNumber}</b><span className="ml-2 text-xs text-zinc-400">{table.state === "open" ? "Подготовлен" : "Не подготовлен"} · {table.seats.filter(s=>s.participant).length} занято</span></div>{isPitBoss && <button disabled={mutationBlocked||table.seats.some(s=>s.participant)} onClick={()=>{if(window.confirm(`${table.state==="open"?"Убрать пустой":"Подготовить"} стол ${table.tableNumber} для текущего турнира? Уже посаженные игроки не перемещаются.`))void command("set_table_state",{tableId:table.id,state:table.state==="open"?"closed":"open"});}} className="min-h-9 shrink-0 rounded border border-white/20 px-2 text-xs">{table.state==="open"?"Убрать из пула":"Подготовить стол"}</button>}</div><div className="mt-3 grid grid-cols-3 gap-2">{table.seats.filter(seat=>seat.number<=9||seat.enabled).map(seat=><button key={seat.number} data-shadow-seat={`${table.id}:${seat.number}`} draggable={Boolean(isPitBoss&&seat.participant&&!mutationBlocked)} onDragStart={event=>{if(!isPitBoss||!seat.participant||mutationBlocked){event.preventDefault();return;} setDraggedPlayer(seat.participant.id);setSelectedPlayer(seat.participant.id);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",seat.participant.id);}} onDragEnd={()=>setDraggedPlayer("")} onDragOver={event=>{if(draggedPlayer||selectedPlayer)event.preventDefault();}} onDrop={event=>{event.preventDefault();suppressSeatClickUntil.current=Date.now()+500;const source=event.dataTransfer.getData("text/plain")||draggedPlayer||selectedPlayer;if(source)moveOrSwapPlayer(source,seat,table.id,table.tableNumber);}} onTouchStart={()=>{if(isPitBoss&&seat.participant&&!mutationBlocked){touchDragPlayer.current=seat.participant.id;setSelectedPlayer(seat.participant.id);}}} onClick={()=>{if(Date.now()<suppressSeatClickUntil.current)return;if(!isPitBoss||mutationBlocked||table.state!=="open"||!seat.enabled)return;if(selectedPlayer){moveOrSwapPlayer(selectedPlayer,seat,table.id,table.tableNumber);}else if(seat.participant)setSelectedPlayer(seat.participant.id);}} disabled={!isPitBoss||mutationBlocked||table.state!=="open"||!seat.enabled} aria-label={`Стол ${table.tableNumber}, место ${seat.number}: ${seat.participant?.name??"свободно"}`} className={`min-h-16 min-w-0 touch-pan-y rounded-lg border p-1 text-xs transition-colors ${seat.participant?"border-amber-500 bg-amber-950/70":"border-emerald-800/60 bg-emerald-950/30"} ${selectedPlayer===seat.participant?.id||draggedPlayer===seat.participant?.id?"ring-2 ring-amber-300":""} disabled:opacity-70`}><b className="block text-sm">МЕСТО {seat.number}</b><span className="block break-words font-semibold">{seat.participant?.name??"Свободно"}</span>{seat.participant&&<span className="block text-[10px] text-zinc-400">Перетащите или выберите</span>}</button>)}</div></article>)}</div>
        </section>
        <aside className={`min-w-0 space-y-4 ${isFrontDesk?"order-1":""}`}>{!isFrontDesk&&participantList}<section className="min-w-0 rounded-xl border border-white/10 bg-zinc-900 p-3"><h2 className="font-bold">История операций</h2><ol className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs">{snapshot.events.slice().reverse().map(e=><li key={e.sequence} className="border-b border-white/5 py-1">#{e.sequence} · {new Date(e.createdAt).toLocaleTimeString("ru-RU")} · {commandLabel[e.command] ?? "Операция Shadow-сессии"}</li>)}</ol></section><p className="min-w-0 break-words rounded border border-sky-800 bg-sky-950/50 p-3 text-xs">Все операции относятся только к synthetic Shadow-сессии; реальные турниры, рейтинги и результаты не затрагиваются.</p></aside>
      </div>
    </>}
  </main>;
}
