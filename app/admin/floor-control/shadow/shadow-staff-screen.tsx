"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SyntheticPkoPanel } from "./synthetic-pko-panel";
type Session = { id: string; createdAt: string; revision: number; status: string; capabilities: string[] };
type Snapshot = { session: { id: string; status: string; revision: number }; tables: Array<{ id: string; tableNumber: number; state: string; seats: Array<{ number: number; enabled: boolean; participant: { id: string; name: string } | null }> }>; participants: Array<{ id: string; number: number; name: string; arrivedAt: string | null; state: string; tableId: string | null; seatNumber: number | null; queueNumber: number | null }>; queue: Array<{ participantId: string; participantNumber: number; displayName: string; queueNumber: number; position: number }>; events: Array<{ sequence: number; command: string; payload: Record<string, unknown>; createdAt: string }> };
const commandLabel: Record<string, string> = {
  create_session: "Создана синтетическая сессия", participant_created: "Добавлен синтетический участник",
  arrival_simulated: "Отмечен приход", participant_queued: "Добавлен в FIFO очередь",
  participant_seated: "Участник посажен", queue_head_seated: "Следующий FIFO участник посажен",
  participant_moved: "Участник пересажен", participants_swapped: "Участники обменялись местами",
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
  const [selectedSeat, setSelectedSeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [online, setOnline] = useState(true);
  const pendingCommand = useRef<{ sessionId: string; key: string; body: Record<string, unknown> } | null>(null);
  const requestId = useRef(0);
  const snapshotRef = useRef<Snapshot | null>(null);
  snapshotRef.current = snapshot;
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const isPitBoss = capabilities.includes("pit_boss");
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
    const markOffline = () => { setOnline(false); setStale(true); };
    const reconnect = () => { setOnline(true); if (selectedId) void refresh(selectedId).catch(e => { setStale(true); setError(e.message); }); };
    setOnline(navigator.onLine);
    window.addEventListener("offline", markOffline); window.addEventListener("online", reconnect);
    return () => { window.removeEventListener("offline", markOffline); window.removeEventListener("online", reconnect); };
  }, [selectedId, refresh]);
  const freeSeatOptions = useMemo(() => snapshot?.tables.flatMap(table => table.state === "open" ? table.seats.filter(seat => seat.enabled && !seat.participant).map(seat => ({ value: `${table.id}:${seat.number}`, label: `Стол ${table.tableNumber} · место ${seat.number}` })) : []) ?? [], [snapshot]);
  async function command(name: string, fields: Record<string, unknown> = {}, retry = false) {
    const current = snapshotRef.current;
    const pending = pendingCommand.current;
    if (!current || busy || !online || stale || (pending && !retry) || (retry && !pending)) return;
    setBusy(true); setError(""); setMessage("");
    const mutation = retry && pending ? pending : { sessionId: current.session.id, key: crypto.randomUUID(), body: { command: name, expectedRevision: current.session.revision, ...fields } };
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
    } catch (e) {
      const rejected = status >= 400 && status < 500;
      const code = e && typeof e === "object" && "code" in e ? String((e as { code?: unknown }).code ?? "") : "";
      if (rejected && code === "REVISION_CONFLICT") {
        try { await refresh(mutation.sessionId); pendingCommand.current = null; setUncertain(false); setError("Состояние изменилось. Загружена актуальная версия; проверьте её перед новой командой."); }
        catch { setStale(true); setUncertain(true); setError("Версия изменилась, но серверное состояние не загрузилось. Действия заблокированы; повторите загрузку или ту же команду."); }
      } else if (rejected) {
        pendingCommand.current = null; setUncertain(false); setError(`Команда отклонена: ${e instanceof Error ? e.message : "ошибка запроса"}`);
        try { await refresh(mutation.sessionId); } catch { setStale(true); }
      } else {
        setUncertain(true); setStale(true); setError(`Результат неизвестен. Заблокированы новые команды. Повторите только исходную команду: ${e instanceof Error ? e.message : "ошибка соединения"}`);
        try { await refresh(mutation.sessionId); } catch { setStale(true); }
      }
    } finally { setBusy(false); }
  }
  const mutationBlocked = busy || stale || uncertain || !online || snapshot?.session.status !== "active";
  if (!sessions.length) return <main className="mx-auto max-w-5xl space-y-4 p-4 text-zinc-100"><p className="inline-flex rounded bg-amber-800 px-2 py-1 text-xs font-black">TEST · SHADOW</p><h1 className="text-2xl font-bold">Front Desk / Pit Boss</h1><p className="rounded border border-white/10 bg-zinc-900 p-4">Нет активных синтетических сессий с выданным вам временным доступом. Попросите Super Admin создать Shadow-сессию и назначить роль.</p></main>;
  const balance = (() => { const tables = snapshot?.tables.filter(t => t.state === "open") ?? []; const counts = tables.map(t => ({ table: t, occupied: t.seats.filter(s => s.participant).length, free: t.seats.find(s => s.enabled && !s.participant) })); const fullest = counts.filter(x => x.occupied).sort((a,b) => b.occupied-a.occupied)[0]; const emptiest = counts.filter(x => x.free && x.table.id !== fullest?.table.id).sort((a,b) => a.occupied-b.occupied)[0]; if (!fullest || !emptiest || fullest.occupied - emptiest.occupied < 2) return null; const participant = fullest.table.seats.find(s => s.participant)?.participant; return participant && emptiest.free ? { participant, from: fullest.table, to: emptiest.table, seat: emptiest.free.number } : null; })();
  return <main className="mx-auto w-full min-w-0 max-w-[1600px] space-y-4 overflow-x-clip p-3 text-zinc-100 sm:p-6"><header className="flex min-w-0 flex-wrap items-end justify-between gap-3"><div className="min-w-0"><p className="inline-flex rounded bg-amber-800 px-2 py-1 text-xs font-black">TEST · SHADOW</p><h1 className="mt-2 text-2xl font-bold">Front Desk / Pit Boss</h1><p className="text-sm text-zinc-400">Изолированная тренировочная сессия · реальные турниры не изменяются</p></div><label className="min-w-0 text-sm">Сессия<select value={selectedId} onChange={e => { if (pendingCommand.current) return; requestId.current += 1; setSnapshot(null); setStale(true); setSelectedId(e.target.value); }} className="mt-1 min-h-11 w-full rounded bg-zinc-800 p-2 sm:w-96">{sessions.map(s => <option key={s.id} value={s.id}>{new Date(s.createdAt).toLocaleString("ru-RU")} · {s.capabilities.join(" / ")}</option>)}</select></label></header>
  {(!online || stale) && <p role="status" className="rounded border border-amber-700 bg-amber-950 p-3">{!online ? "Нет сети: команды заблокированы." : "Состояние устарело: команды заблокированы до обновления."} <button disabled={!online || busy} onClick={() => void refresh().catch(e => { setStale(true); setError(e.message); })} className="ml-2 underline">Обновить</button></p>}
  {uncertain && pendingCommand.current && <button disabled={busy || !online} onClick={() => void command("", {}, true)} className="min-h-10 rounded border border-amber-400 px-3">Повторить ту же операцию</button>}
  {message && <p role="status" className="rounded border border-emerald-700 bg-emerald-950 p-3">{message}</p>}{error && <p role="alert" className="rounded border border-red-700 bg-red-950 p-3">{error}</p>}
  {snapshot && <><section className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Игроки",snapshot.participants.length],["Пришли",snapshot.participants.filter(p=>p.arrivedAt).length],["Занято",snapshot.tables.reduce((n,t)=>n+t.seats.filter(s=>s.participant).length,0)],["Очередь FIFO",snapshot.queue.length]].map(([label,value])=><div key={String(label)} className="rounded border border-white/10 bg-zinc-900 p-3"><span className="text-xs text-zinc-400">{label}</span><b className="block text-xl">{value}</b></div>)}</section>
  {isPitBoss && <SyntheticPkoPanel sessionId={snapshot.session.id} revision={snapshot.session.revision} sessionStatus={snapshot.session.status} participants={snapshot.participants} enabled onSessionChanged={refreshAfterPko} />}
  {queueHead && <section className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/40 p-3"><div className="min-w-0"><b className="break-words">Следующий в FIFO: #{queueHead.queueNumber} · {queueHead.displayName}</b><p className="text-xs text-zinc-300">Ticket стабильный; посадка требует подтверждения выбора стола.</p></div><div className="flex min-w-0 flex-1 flex-wrap gap-2"><select aria-label="Свободное место для очереди" value={selectedSeat} onChange={e=>setSelectedSeat(e.target.value)} className="min-h-10 min-w-0 max-w-full flex-1 rounded bg-zinc-800 p-2"><option value="">Выберите место</option>{freeSeatOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select><button disabled={mutationBlocked||!selectedSeat} onClick={()=>{const [tableId,seat]=selectedSeat.split(":");if(window.confirm(`Посадить #${queueHead.queueNumber} ${queueHead.displayName} на выбранное место?`))void command("seat_next",{tableId,seatNumber:Number(seat)});}} className="min-h-10 max-w-full rounded bg-emerald-700 px-3 disabled:opacity-40">Посадить следующего</button></div></section>}
  <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,.7fr)]"><section className="min-w-0 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Столы и места</h2>{isPitBoss && <button disabled={mutationBlocked} onClick={()=>void command("add_table")} className="min-h-10 rounded border border-amber-500/50 px-3">Добавить стол</button>}</div>{balance && isPitBoss && <div className="min-w-0 rounded border border-amber-500/30 bg-zinc-900 p-3"><b>Предложение баланса</b><p className="break-words">{balance.participant.name}: стол {balance.from.tableNumber} → стол {balance.to.tableNumber}, место {balance.seat}</p><button disabled={mutationBlocked} onClick={()=>window.confirm("Подтвердить только это одно перемещение?")&&void command("move_participant",{participantId:balance.participant.id,tableId:balance.to.id,seatNumber:balance.seat})} className="mt-2 min-h-10 rounded bg-amber-500 px-3 font-semibold text-black">Подтвердить перемещение</button></div>}<div className="grid min-w-0 gap-3 md:grid-cols-2">{snapshot.tables.map(table=><article key={table.id} className="min-w-0 rounded-xl border border-white/10 bg-zinc-900 p-3"><div className="flex min-w-0 flex-wrap items-center justify-between gap-2"><div className="min-w-0"><b>Стол {table.tableNumber}</b><span className="ml-2 text-xs text-zinc-400">{table.state === "open" ? "Открыт" : "Закрыт"}</span></div>{isPitBoss && <button disabled={mutationBlocked||table.seats.some(s=>s.participant)} onClick={()=>{if(window.confirm(`Вывести пустой стол ${table.tableNumber} из синтетического зала?`))void command("set_table_state",{tableId:table.id,state:table.state==="open"?"closed":"open"});}} className="min-h-9 shrink-0 rounded border border-white/20 px-2 text-xs">{table.state==="open"?"Растворить пустой стол":"Открыть стол"}</button>}</div><div className="mt-3 grid grid-cols-3 gap-2">{table.seats.filter(seat=>seat.number<=9||seat.enabled).map(seat=><button key={seat.number} disabled={!isPitBoss||!selectedPlayer||mutationBlocked||table.state!=="open"||!seat.enabled} onClick={()=>{if(seat.participant&&seat.participant.id!==selectedPlayer){if(window.confirm("Поменять выбранного игрока с занятым местом?"))void command("swap_participants",{participantA:selectedPlayer,participantB:seat.participant.id});}else if(!seat.participant)void command("move_participant",{participantId:selectedPlayer,tableId:table.id,seatNumber:seat.number});}} className={`min-h-14 min-w-0 rounded border p-1 text-xs ${seat.participant?"border-amber-500 bg-amber-950":"border-white/10 bg-zinc-800"} disabled:opacity-70`}><b>Место {seat.number}</b><span className="block truncate">{seat.participant?.name??"Свободно"}</span></button>)}</div></article>)}</div></section>
  <aside className="min-w-0 space-y-4"><section className="min-w-0 rounded-xl border border-white/10 bg-zinc-900 p-3"><h2 className="font-bold">Участники и приход</h2><ul className="mt-2 max-h-[55vh] space-y-2 overflow-y-auto">{snapshot.participants.map(p=><li key={p.id} data-testid={`staff-participant-${p.number}`} className={`min-w-0 rounded border p-2 ${selectedPlayer===p.id?"border-amber-400":"border-white/10"}`}><button onClick={()=>setSelectedPlayer(selectedPlayer===p.id?"":p.id)} className="min-h-10 w-full min-w-0 text-left"><b className="break-words">{p.name}</b><span className="block text-xs text-zinc-400">{p.arrivedAt?"Пришёл":"Ожидает прихода"} · {p.state==="queued"?`FIFO #${p.queueNumber}`:p.state==="seated"?`стол/место ${p.seatNumber}`:"без места"}</span></button><div className="mt-2 flex flex-wrap gap-2">{!p.arrivedAt&&<button disabled={mutationBlocked} onClick={()=>void command("simulate_arrival",{participantId:p.id})} className="min-h-9 rounded bg-zinc-800 px-2 text-xs">Отметить приход</button>}{p.arrivedAt&&p.state==="unseated"&&<><button disabled={mutationBlocked} onClick={()=>void command("queue_participant",{participantId:p.id})} className="min-h-9 rounded bg-zinc-800 px-2 text-xs">В FIFO</button>{freeSeatOptions.length>0&&<select aria-label={`Место для ${p.name}`} value={selectedSeat} onChange={e=>setSelectedSeat(e.target.value)} className="min-h-9 max-w-full rounded bg-zinc-800 p-1 text-xs"><option value="">Место</option>{freeSeatOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>}<button disabled={mutationBlocked||!selectedSeat} onClick={()=>{const [tableId,seat]=selectedSeat.split(":");void command("seat_participant",{participantId:p.id,tableId,seatNumber:Number(seat)});}} className="min-h-9 rounded bg-emerald-800 px-2 text-xs disabled:opacity-40">Посадить</button></>}{p.state==="seated"&&isPitBoss&&<button disabled={mutationBlocked} onClick={()=>void command("release_seat",{participantId:p.id})} className="min-h-9 rounded bg-zinc-800 px-2 text-xs">Освободить место</button>}</div></li>)}</ul></section><section className="min-w-0 rounded-xl border border-white/10 bg-zinc-900 p-3"><h2 className="font-bold">История операций</h2><ol className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs">{snapshot.events.slice().reverse().map(e=><li key={e.sequence} className="border-b border-white/5 py-1">#{e.sequence} · {new Date(e.createdAt).toLocaleTimeString("ru-RU")} · {commandLabel[e.command] ?? "Операция Shadow-сессии"}</li>)}</ol></section><p className="min-w-0 break-words rounded border border-sky-800 bg-sky-950/50 p-3 text-xs">PKO accounting и действия дилера не подключаются к tournament API. Эта страница работает только с синтетическими Shadow-событиями; производственные ledger, результаты и роли не затрагиваются.</p></aside></div></>}
  </main>;
}
