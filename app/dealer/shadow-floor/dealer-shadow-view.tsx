"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PkoEntry } from "@/lib/progressive-knockout-core";
import { LocalRoleSwitcher } from "../../admin/floor-control/shadow/local-role-switcher";

type StaffTable = {
  session: { id: string; revision: number; status: string };
  table: { id: string; tableNumber: number; state: string; seats: Array<{ number: number; enabled: boolean; participant: { id: string; number: number; name: string } | null }> };
  participants: Array<{ id: string; number: number; name: string; arrivedAt: string | null; state: string; seatNumber: number | null }>;
};
type PkoContext = { sessionId: string; revision: number; sessionStatus: string; sessionPhase: "pre_start" | "running"; tableNumber: number; entries: PkoEntry[]; outstandingBounty: number; distributedRatingPoints: number; finished: boolean };
type DealerSession = { id: string; tableNumber: number; revision: number; createdAt: string; tableId: string };
type ShareDraft = { recipientEntryId: string; points: string };
type PendingMutation = { key: string; body: { expectedRevision: number; event: { eventId: string; kind: "knockout"; eliminatedEntryId: string; shares: Array<{ recipientEntryId: string; points: number }> } } };

export function DealerShadowView({ initialSessions, requestedSessionId }: { initialSessions: DealerSession[]; requestedSessionId: string | null }) {
  const [id, setId] = useState(initialSessions.find(item => item.id === requestedSessionId)?.id ?? initialSessions[0]?.id ?? "");
  const [snapshot, setSnapshot] = useState<StaffTable | null>(null);
  const [pko, setPko] = useState<PkoContext | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [victimEntryId, setVictimEntryId] = useState("");
  const [shares, setShares] = useState<ShareDraft[]>([{ recipientEntryId: "", points: "" }]);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [stale, setStale] = useState(false);
  const pending = useRef<PendingMutation | null>(null);
  const requestSequence = useRef(0);
  const [recipientSearch, setRecipientSearch] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    const request = ++requestSequence.current;
    const [tableResponse, pkoResponse] = await Promise.all([
      fetch(`/api/floor-control/shadow/dealer/sessions/${id}`, { cache: "no-store" }),
      fetch(`/api/floor-control/shadow/dealer/sessions/${id}/pko`, { cache: "no-store" }),
    ]);
    const [tableData, pkoData] = await Promise.all([tableResponse.json(), pkoResponse.json()]);
    if (!tableResponse.ok) throw new Error(tableData.error || "Не удалось загрузить назначенный стол");
    if (!pkoResponse.ok) throw new Error(pkoData.error || "Не удалось загрузить список активных входов");
    if (request !== requestSequence.current) return;
    setSnapshot(tableData); setPko(pkoData); setStale(false);
    const activeIds = new Set((pkoData.entries as PkoEntry[]).map(entry => entry.entryId));
    if (!activeIds.has(victimEntryId)) { setVictimEntryId(""); setShares([{ recipientEntryId: "", points: "" }]); }
  }, [id, victimEntryId]);

  useEffect(() => {
    if (!id) return;
    const sequenceRef = requestSequence;
    void load().catch(reason => setError(reason instanceof Error ? reason.message : "Не удалось загрузить стол"));
    const timer = window.setInterval(() => { if (navigator.onLine && !busy) void load().catch(() => setStale(true)); }, 2000);
    return () => { sequenceRef.current++; window.clearInterval(timer); };
  }, [id, load, busy]);

  const nameById = useMemo(() => new Map(snapshot?.participants.map(person => [person.id, person.name]) ?? []), [snapshot]);
  const victim = pko?.entries.find(entry => entry.entryId === victimEntryId);
  const recipientOptions = (pko?.entries ?? []).filter(entry => entry.entryId !== victimEntryId && !shares.some(share => share.recipientEntryId === entry.entryId));
  const recipientName = (entryId: string) => {
    const entry = pko?.entries.find(item => item.entryId === entryId);
    return entry ? nameById.get(entry.playerId) ?? "Игрок за столом" : "Выберите получателя";
  };

  async function submitKnockout(retry = false) {
    if (!snapshot || !pko || busy || stale || (retry ? !pending.current : uncertain || pko.finished || pko.sessionStatus !== "active" || pko.sessionPhase !== "running")) return;
    let mutation: PendingMutation;
    if (retry && pending.current) mutation = pending.current;
    else {
      const activeVictim = pko.entries.find(entry => entry.entryId === victimEntryId);
      if (!activeVictim) { setError("Выберите действующий вход выбывшего за вашим столом."); return; }
      const selected = shares.filter(share => share.recipientEntryId);
      const normalized = selected.map(share => ({ recipientEntryId: share.recipientEntryId, points: share.points.trim() ? Number(share.points) : selected.length === 1 ? activeVictim.bounty : 0 }));
      if (!normalized.length || normalized.some(share => !Number.isSafeInteger(share.points) || share.points <= 0) || new Set(normalized.map(share => share.recipientEntryId)).size !== normalized.length || normalized.reduce((sum, share) => sum + share.points, 0) !== activeVictim.bounty) {
        setError(`Доли получателей должны быть положительными целыми числами и в сумме равняться баунти ${activeVictim.bounty}.`); return;
      }
      mutation = { key: crypto.randomUUID(), body: { expectedRevision: pko.revision, event: { eventId: crypto.randomUUID(), kind: "knockout", eliminatedEntryId: activeVictim.entryId, shares: normalized } } };
      pending.current = mutation;
    }
    setBusy(true); setError(""); setNotice("");
    let status = 0;
    try {
      const response = await fetch(`/api/floor-control/shadow/dealer/sessions/${id}/pko`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": mutation.key }, body: JSON.stringify(mutation.body) });
      status = response.status;
      const data = await response.json();
      if (!response.ok) { const failure = new Error(data.error || "KO отклонён") as Error & { code?: string }; failure.code = data.code; throw failure; }
      pending.current = null; setUncertain(false); setNotice(`KO записан в журнал за столом ${data.tableNumber}. Seat, вход и баунти обновлены.`);
      setVictimEntryId(""); setShares([{ recipientEntryId: "", points: "" }]);
      await load();
    } catch (reason) {
      const code = reason && typeof reason === "object" && "code" in reason ? String((reason as { code?: unknown }).code ?? "") : "";
      if (status >= 400 && status < 500) {
        if (code === "REVISION_CONFLICT") {
          try { await load(); pending.current = null; setUncertain(false); setError("Состояние стола изменилось. Обновлён канонический список; проверьте игроков перед новой записью."); }
          catch { setStale(true); setUncertain(true); setError("Конфликт версии; актуальное состояние не загрузилось. Новые KO заблокированы."); }
        } else {
          pending.current = null; setUncertain(false); setError(reason instanceof Error ? reason.message : "KO отклонён сервером");
        }
      } else {
        setUncertain(true); setStale(true); setError("Результат KO неизвестен. Не создавайте новое событие; повторите только исходный запрос с тем же ключом.");
        try { await load(); } catch { setStale(true); }
      }
    } finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-5xl space-y-4 p-4 text-zinc-100">
    <LocalRoleSwitcher current="dealer" />
    <p className="inline-flex rounded bg-amber-800 px-2 py-1 text-xs font-black">TEST · SHADOW</p>
    <h1 className="text-2xl font-bold">Дилер · назначенный стол</h1>
    {initialSessions.length > 1 && <select aria-label="Назначенный стол" value={id} onChange={event => { if (pending.current) return; setSnapshot(null); setPko(null); setStale(true); setId(event.target.value); }} className="min-h-11 rounded bg-zinc-800 p-2">{initialSessions.map(session => <option key={session.id} value={session.id}>Стол {session.tableNumber} · {new Date(session.createdAt).toLocaleString("ru-RU")}</option>)}</select>}
    {!initialSessions.length && <p className="rounded border border-white/10 bg-zinc-900 p-4">Дилеру не назначен стол в активной synthetic-сессии.</p>}
    {error && <p role="alert" className="rounded bg-red-950 p-3">{error}</p>}{notice && <p role="status" className="rounded bg-emerald-950 p-3">{notice}</p>}
    {uncertain && pending.current && <button disabled={busy||stale} onClick={() => void submitKnockout(true)} className="min-h-11 rounded bg-amber-500 px-4 font-bold text-black">Повторить тот же запрос</button>}
    {stale && <button disabled={busy} onClick={() => void load().catch(reason => setError(reason.message))} className="min-h-10 rounded border border-amber-500 px-3">Обновить стол</button>}
    {snapshot && pko && <>
      <section aria-live="polite" className="rounded-xl border border-white/10 bg-zinc-900 p-4"><h2 className="text-xl font-bold">Стол {snapshot.table.tableNumber}</h2><p className="text-sm text-zinc-400">Обновление каждые 2 секунды · только назначенный стол · {snapshot.participants.filter(person => person.state === "seated").length} игроков</p><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">{snapshot.table.seats.filter(seat => seat.number <= 9 || seat.enabled).sort((a,b) => a.number-b.number).map(seat => <div key={seat.number} className={`min-h-20 rounded border p-3 ${seat.participant ? "border-amber-500 bg-amber-950" : "border-white/10 bg-zinc-800"}`}><span className="text-sm text-zinc-400">Место {seat.number}</span><b className="mt-1 block break-words">{seat.participant?.name ?? "Свободно"}</b>{seat.participant && <span className="text-xs text-zinc-400">{pko.entries.find(entry => entry.playerId === seat.participant?.id) ? "Активный вход PKO" : "Без активного входа"}</span>}</div>)}</div></section>
      <section className="space-y-3 rounded-xl border border-rose-500/30 bg-zinc-950 p-4" aria-label="Запись KO дилером"><div><p className="inline-flex rounded bg-rose-950 px-2 py-1 text-[11px] font-black text-rose-200">ТОЛЬКО СВОЙ СТОЛ · SHADOW</p><h2 className="mt-2 text-lg font-bold">Зарегистрировать нокаут</h2><p className="text-sm text-zinc-400">Выберите активный вход выбывшего и получателя. Для split укажите точные доли — сумма должна равняться его текущему баунти.</p></div>
        {pko.finished ? <p className="rounded bg-zinc-900 p-3">Синтетический PKO завершён. Новые KO недоступны.</p> : pko.sessionPhase !== "running" ? <p className="rounded bg-zinc-900 p-3">Запись KO откроется после того, как Pit Boss подтвердит начало игры.</p> : <>
          <label className="block text-sm">Выбыл<select aria-label="Выбыл" value={victimEntryId} onChange={event => { setVictimEntryId(event.target.value); setShares([{ recipientEntryId: "", points: "" }]); }} className="mt-1 min-h-11 w-full rounded bg-zinc-800 p-2"><option value="">Выберите игрока своего стола</option>{pko.entries.map(entry => <option key={entry.entryId} value={entry.entryId}>{nameById.get(entry.playerId) ?? "Игрок"} · баунти {entry.bounty}</option>)}</select></label>
          {victim && <><label className="block text-sm">Поиск получателя<input value={recipientSearch} onChange={event => setRecipientSearch(event.target.value)} placeholder="Фильтр по нику" className="mt-1 min-h-10 w-full rounded bg-zinc-800 px-3" /></label>
            <div className="space-y-2">{shares.map((share,index)=><div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px_auto]"><select aria-label={`Получатель ${index+1}`} value={share.recipientEntryId} onChange={event => setShares(current=>current.map((item,i)=>i===index?{...item,recipientEntryId:event.target.value}:item))} className="min-h-11 min-w-0 rounded bg-zinc-800 p-2"><option value="">Выберите получателя</option>{pko.entries.filter(entry=>entry.entryId!==victimEntryId&&(entry.entryId===share.recipientEntryId||!shares.some(other=>other.recipientEntryId===entry.entryId))).filter(entry=>(nameById.get(entry.playerId)??"").toLocaleLowerCase("ru-RU").includes(recipientSearch.trim().toLocaleLowerCase("ru-RU"))).map(entry=><option key={entry.entryId} value={entry.entryId}>{nameById.get(entry.playerId)??"Игрок"} · баунти {entry.bounty}</option>)}</select><label className="text-xs text-zinc-400">Доля очков<input aria-label={`Доля получателя ${index+1}`} type="number" min="1" step="1" value={share.points} placeholder={shares.length===1?String(victim.bounty):"Укажите"} onChange={event=>setShares(current=>current.map((item,i)=>i===index?{...item,points:event.target.value}:item))} className="mt-1 min-h-10 w-full rounded bg-zinc-800 px-2 text-sm text-white"/></label>{shares.length>1&&<button type="button" onClick={()=>setShares(current=>current.filter((_,i)=>i!==index))} className="min-h-10 self-end rounded border border-white/20 px-3">Убрать</button>}</div>)}
              {recipientOptions.length>0&&<button type="button" onClick={()=>setShares(current=>[...current,{recipientEntryId:"",points:""}])} className="min-h-10 rounded border border-white/20 px-3">Добавить получателя split</button>}
            </div>
            <div className="rounded border border-white/10 bg-zinc-900 p-3 text-sm"><b>Проверка перед записью</b><p>Выбывает: {nameById.get(victim.playerId) ?? "Игрок"} · баунти {victim.bounty}</p><p>Получатели: {shares.filter(share=>share.recipientEntryId).map(share=>`${recipientName(share.recipientEntryId)} — ${share.points || (shares.length===1?victim.bounty:"?")} очков`).join("; ") || "не выбраны"}</p><p>Сумма долей: {shares.reduce((sum,share)=>sum+(Number(share.points)||(!share.points&&shares.length===1&&share.recipientEntryId?victim.bounty:0)),0)} / {victim.bounty}</p></div>
            <button disabled={busy||stale||uncertain||shares.reduce((sum,share)=>sum+(Number(share.points)||(!share.points&&shares.length===1&&share.recipientEntryId?victim.bounty:0)),0)!==victim.bounty||!shares[0]?.recipientEntryId} onClick={()=>void submitKnockout()} className="min-h-12 w-full rounded bg-rose-700 px-4 font-bold disabled:opacity-40">Подтвердить KO</button>
          </>}
        </>}
      </section>
    </>}
  </main>;
}
