"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFloorControlUuid } from "@/lib/floor-control-uuid";
import { type PkoEvent, type PkoSnapshot } from "@/lib/progressive-knockout-core";
import { REBALANCED_PKO_STARTING_BOUNTY, type ScoringRulesVersion } from "@/lib/rating-scoring-rules";

type Participant = { id: string; number: number; name: string; arrivedAt: string | null };
type LedgerEvent = { sequence: number; actorId: string; createdAt: string; event: PkoEvent };
type Ledger = { revision: number; sessionStatus: string; scoringRulesVersion: ScoringRulesVersion; startingBounty: number; events: LedgerEvent[]; snapshot: PkoSnapshot };
type Pending = { key: string; body: { expectedRevision: number; event: PkoEvent } };

function emptyLedger(): Ledger { return { revision: 0, sessionStatus: "active", scoringRulesVersion: "bounty_rebalance_v1", startingBounty: REBALANCED_PKO_STARTING_BOUNTY, events: [], snapshot: { entries: [], players: [], totalBountyCreated: 0, distributedRatingPoints: 0, outstandingBounty: 0, finished: false, voidedKnockoutIds: [], voidedFinishIds: [] } }; }

export function SyntheticPkoPanel({ sessionId, revision, sessionStatus, participants, enabled, onSessionChanged }: { sessionId: string; revision: number; sessionStatus: string; participants: Participant[]; enabled: boolean; onSessionChanged: (revision: number) => Promise<void> }) {
  const [ledger, setLedger] = useState<Ledger>(emptyLedger);
  const [currentRevision, setCurrentRevision] = useState(revision);
  const [victimEntryId, setVictimEntryId] = useState("");
  const [recipientEntryId, setRecipientEntryId] = useState("");
  const [splitShares, setSplitShares] = useState<Array<{ recipientEntryId: string; points: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<Pending | null>(null);
  const participantById = useMemo(() => new Map(participants.map(item => [item.id, item])), [participants]);
  const activeEntries = ledger.snapshot.entries.filter(entry => entry.status === "active");
  const victim = activeEntries.find(entry => entry.entryId === victimEntryId);
  const activeRecipientOptions = activeEntries.filter(entry => entry.entryId !== victimEntryId);

  const load = useCallback(async () => {
    const response = await fetch(`/api/admin/floor-control/shadow/staff/sessions/${sessionId}/pko`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось загрузить PKO-журнал");
    setLedger(data);
    setLoaded(true);
    setCurrentRevision((current: number) => Math.max(current, data.revision));
    if (!data.snapshot.entries.some((entry: PkoSnapshot["entries"][number]) => entry.entryId === victimEntryId && entry.status === "active")) {
      setVictimEntryId(""); setRecipientEntryId(""); setSplitShares([]);
    }
    return data as Ledger;
  }, [sessionId, victimEntryId]);

  useEffect(() => { setCurrentRevision((current: number) => Math.max(current, revision)); }, [revision]);

  useEffect(() => { let current = true; void load().catch(e => { if (current) setError(e instanceof Error ? e.message : "PKO недоступен"); }); return () => { current = false; }; }, [load, revision]);

  async function submit(event: PkoEvent, retry = false) {
    if (!enabled || sessionStatus !== "active" || busy || (pending.current && !retry)) return;
    setBusy(true); setError(""); setNotice("");
    const request = retry && pending.current ? pending.current : { key: createFloorControlUuid(), body: { expectedRevision: currentRevision, event } };
    pending.current = request;
    let status = 0;
    try {
      const response = await fetch(`/api/admin/floor-control/shadow/staff/sessions/${sessionId}/pko`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": request.key }, body: JSON.stringify(request.body) });
      status = response.status;
      const data = await response.json();
      if (!response.ok) { const failure = new Error(data.error || "PKO-событие отклонено") as Error & { code?: string }; failure.code = data.code; throw failure; }
      pending.current = null; setUncertain(false); setCurrentRevision(data.revision); setNotice(`Синтетическое событие записано · состояние зала #${data.revision}`);
      await onSessionChanged(data.revision);
      try { await load(); } catch { setError("Событие сохранено, но журнал не обновился. Обновите его перед следующей операцией."); }
    } catch (reason) {
      const rejected = status >= 400 && status < 500;
      if (rejected) {
        const code = reason && typeof reason === "object" && "code" in reason ? String((reason as { code?: unknown }).code ?? "") : "";
        if (code === "REVISION_CONFLICT") {
          try { const canonical = await load(); await onSessionChanged(canonical.revision); pending.current = null; setUncertain(false); setError("Состояние изменилось. Обновлён канонический PKO-журнал; проверьте его перед новым действием."); }
          catch { setUncertain(true); setError("Конфликт версии; журнал не удалось обновить. Повторите только исходный запрос."); }
        } else { pending.current = null; setUncertain(false); setError(reason instanceof Error ? reason.message : "PKO-событие отклонено"); }
      } else {
        setUncertain(true); setError(`Результат неизвестен. Не создавайте новое событие; повторите ту же команду с исходным ключом. ${reason instanceof Error ? reason.message : ""}`);
      }
    } finally { setBusy(false); }
  }

  function setVictim(id: string) { setVictimEntryId(id); setRecipientEntryId(""); setSplitShares([]); }
  function addShare() {
    if (!victim) return;
    const candidates = activeEntries.filter(entry => entry.entryId !== victim.entryId && !splitShares.some(share => share.recipientEntryId === entry.entryId));
    if (!candidates.length) return;
    const defaultPoints = Math.max(1, victim.bounty - splitShares.reduce((sum, share) => sum + (Number(share.points) || 0), 0));
    setSplitShares([...splitShares, { recipientEntryId: candidates[0].entryId, points: String(defaultPoints) }]);
  }
  const sharedTotal = splitShares.reduce((sum, share) => sum + (Number(share.points) || 0), 0);
  const voidedKnockouts = new Set(ledger.snapshot.voidedKnockoutIds);
  const voidedFinishes = new Set(ledger.snapshot.voidedFinishIds);
  const participantName = (id: string) => participantById.get(id)?.name ?? `Синтетический участник ${id.slice(0, 8)}`;
  const entryName = (id: string) => { const entry = ledger.snapshot.entries.find(item => item.entryId === id); return entry ? participantName(entry.playerId) : `Вход ${id.slice(0, 8)}`; };
  const noMutation = !enabled || sessionStatus !== "active" || busy || uncertain || !loaded;

  return <section aria-label="Синтетический журнал PKO" className="space-y-3 rounded-xl border border-rose-500/30 bg-zinc-950 p-3 sm:p-4">
    <header className="flex flex-wrap items-center justify-between gap-2"><div><p className="inline-flex rounded bg-rose-950 px-2 py-1 text-[11px] font-black tracking-wide text-rose-200">ТОЛЬКО SHADOW · НЕ РЕАЛЬНЫЙ PKO</p><h2 className="mt-1 text-lg font-bold">Синтетический PKO-журнал</h2><p className="text-xs text-zinc-400">Канонический replay PKO, но отдельные события Shadow-сессии; физическая печать не связана с PKO.</p></div><button disabled={busy} onClick={() => void load().catch(e => setError(e.message))} className="min-h-10 rounded border border-white/20 px-3 text-sm">Обновить журнал</button></header>
    {notice && <p role="status" className="rounded border border-emerald-800 bg-emerald-950/50 p-2 text-sm">{notice}</p>}{error && <p role="alert" className="rounded border border-red-800 bg-red-950/50 p-2 text-sm">{error}</p>}
    {uncertain && pending.current && <button disabled={busy} onClick={() => void submit(pending.current!.body.event, true)} className="min-h-10 rounded bg-amber-500 px-3 font-semibold text-black">Повторить ту же операцию</button>}
    <div className="grid gap-3 xl:grid-cols-3">
      <div className="space-y-2 rounded-lg border border-white/10 p-3"><h3 className="font-semibold">Вход / повторный вход</h3><div className="max-h-56 space-y-2 overflow-y-auto">{participants.filter(person => person.arrivedAt).map(person => {
        const entries = ledger.snapshot.entries.filter(entry => entry.playerId === person.id);
        const current = entries.find(entry => entry.status === "active");
        const action = entries.length ? "Повторный вход" : "Первый вход";
        const earned = entries.reduce((sum, entry) => sum + entry.earnedKoPoints + entry.winnerBountyPoints, 0);
 return <div key={person.id} data-testid={`synthetic-pko-player-${person.id}`} className="flex items-center justify-between gap-2 rounded bg-zinc-900 p-2 text-sm"><span className="min-w-0 truncate">{person.name}<small className="block text-xs text-zinc-400">{entries.length ? `${entries.length} физических вход(а) · ${current ? `баунти ${current.bounty}` : "выбыл"} · заработано KO ${earned}` : "не входил"}</small></span><button disabled={noMutation || Boolean(current) || ledger.snapshot.finished} onClick={() => void submit({ eventId: createFloorControlUuid(), kind: "entry", entryId: createFloorControlUuid(), playerId: person.id, startingBounty: ledger.startingBounty })} className="min-h-9 shrink-0 rounded bg-zinc-800 px-2 text-xs disabled:opacity-40">{action}</button></div>;
      })}</div></div>
      <div className="space-y-2 rounded-lg border border-white/10 p-3"><h3 className="font-semibold">Нокаут · явные доли</h3><label className="block text-xs">Выбывший вход<select aria-label="Выбывший вход" value={victimEntryId} onChange={event => setVictim(event.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"><option value="">Выберите активный вход</option>{activeEntries.map(entry => <option key={entry.entryId} value={entry.entryId}>{participantName(entry.playerId)} · баунти {entry.bounty}</option>)}</select></label>
        {victim && <><label className="block text-xs">Получатель<select aria-label="Получатель нокаута" value={recipientEntryId} onChange={event => setRecipientEntryId(event.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"><option value="">Выберите активный вход</option>{activeRecipientOptions.map(entry => <option key={entry.entryId} value={entry.entryId}>{participantName(entry.playerId)} · баунти {entry.bounty}</option>)}</select></label>
          <div className="space-y-2">{splitShares.map((share, index) => <div key={`${index}:${share.recipientEntryId}`} className="grid grid-cols-[1fr_90px_auto] items-end gap-2"><label className="min-w-0 text-xs">Доля<select aria-label={`Получатель доли ${index + 1}`} value={share.recipientEntryId} onChange={event => setSplitShares(splitShares.map((item, i) => i === index ? { ...item, recipientEntryId: event.target.value } : item))} className="mt-1 min-h-9 w-full rounded bg-zinc-800 p-1">{activeRecipientOptions.map(entry => <option key={entry.entryId} value={entry.entryId}>{participantName(entry.playerId)}</option>)}</select></label><label className="text-xs">Очки<input aria-label={`Очки доли ${index + 1}`} inputMode="numeric" value={share.points} onChange={event => setSplitShares(splitShares.map((item, i) => i === index ? { ...item, points: event.target.value.replace(/\D/g, "") } : item))} className="mt-1 min-h-9 w-full rounded bg-zinc-800 p-1" /></label><button aria-label="Убрать долю" onClick={() => setSplitShares(splitShares.filter((_, i) => i !== index))} className="min-h-9 rounded border border-white/20 px-2">×</button></div>)}</div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>Баунти выбывшего: <b>{victim.bounty}</b> · распределено: <b>{sharedTotal}</b></span><button onClick={addShare} disabled={noMutation || activeRecipientOptions.length <= splitShares.length} className="min-h-9 rounded border border-white/20 px-2">Добавить получателя</button></div>
          <p className="text-xs text-zinc-400">Доли вводятся явно и в сумме должны равняться баунти. Каждый share проходит через каноническое деление 50/50; нечётный остаток увеличивает растущий баунти.</p>
          <button disabled={noMutation || !recipientEntryId || splitShares.length !== 0 || !victim} onClick={() => void submit({ eventId: createFloorControlUuid(), kind: "knockout", eliminatedEntryId: victim.entryId, shares: [{ recipientEntryId, points: victim.bounty }] })} className="min-h-10 w-full rounded bg-rose-800 px-3 font-semibold disabled:opacity-40">Зафиксировать обычный KO · {victim.bounty} очков</button>
          {splitShares.length > 0 && <button disabled={noMutation || sharedTotal !== victim.bounty || splitShares.length < 2 || new Set(splitShares.map(share => share.recipientEntryId)).size !== splitShares.length || splitShares.some(share => Number(share.points) <= 0 || share.recipientEntryId === victim.entryId)} onClick={() => void submit({ eventId: createFloorControlUuid(), kind: "knockout", eliminatedEntryId: victim.entryId, shares: splitShares.map(share => ({ recipientEntryId: share.recipientEntryId, points: Number(share.points) })) })} className="min-h-10 w-full rounded border border-rose-400 px-3 font-semibold disabled:opacity-40">Зафиксировать совместный KO</button>}
        </>}
      </div>
      <div className="space-y-2 rounded-lg border border-white/10 p-3"><h3 className="font-semibold">Баланс synthetic-турнира</h3><dl className="grid grid-cols-2 gap-2 text-sm"><dt>Создано баунти</dt><dd className="text-right">{ledger.snapshot.totalBountyCreated}</dd><dt>Начислено KO</dt><dd className="text-right">{ledger.snapshot.distributedRatingPoints - ledger.snapshot.players.reduce((sum, player) => sum + player.winnerBountyPoints, 0)}</dd><dt>Выплата победителю</dt><dd className="text-right">{ledger.snapshot.players.reduce((sum, player) => sum + player.winnerBountyPoints, 0)}</dd><dt>Осталось баунти</dt><dd className="text-right">{ledger.snapshot.outstandingBounty}</dd></dl>
        <p className="text-xs text-zinc-400">Правила этой сессии: {ledger.scoringRulesVersion} · новый вход создаёт баунти {ledger.startingBounty}. Re-entry сбрасывает баунти до {ledger.startingBounty}, накопленные KO-очки сохраняются. Участников с активным входом: {activeEntries.length}.</p>
        <p className="text-xs text-zinc-500">Нокаут не перемещает игрока автоматически. Освобождение места и повторная посадка выполняются отдельно.</p>
        {activeEntries.length === 1 && <button disabled={noMutation || ledger.snapshot.finished} onClick={() => { const entry = activeEntries[0]; if (window.confirm(`Завершить synthetic PKO? Остаток баунти ${entry.bounty} будет начислен победителю ${participantName(entry.playerId)}.`)) void submit({ eventId: createFloorControlUuid(), kind: "finish", winnerEntryId: entry.entryId }); }} className="min-h-10 w-full rounded bg-emerald-700 px-3 font-semibold disabled:opacity-40">Завершить и выплатить остаток победителю</button>}
      </div>
    </div>
    <section className="rounded-lg border border-white/10 p-3"><h3 className="font-semibold">История событий PKO · сохраняется при обновлении</h3><ol className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs">{ledger.events.slice().reverse().map(row => {
      const event = row.event; const voided = (event.kind === "knockout" && voidedKnockouts.has(event.eventId)) || (event.kind === "finish" && voidedFinishes.has(event.eventId)); let detail = "";
      if (event.kind === "entry") detail = `${participantName(event.playerId)} · вход ${event.entryId.slice(0, 8)} · баунти ${event.startingBounty ?? ledger.startingBounty}`;
      if (event.kind === "knockout") detail = `${entryName(event.eliminatedEntryId)} выбыл · ${event.shares.map(share => `${entryName(share.recipientEntryId)} +${share.points}`).join(" / ")}`;
      if (event.kind === "finish") detail = `Победитель ${entryName(event.winnerEntryId)} · выплата остатка баунти`;
      if (event.kind === "void_knockout" || event.kind === "void_finish") detail = `Отмена события ${event.targetEventId.slice(0, 8)}`;
      const stateLabel = voided ? "Отменён" : event.kind === "void_knockout" || event.kind === "void_finish" ? "Отмена записана" : "Активен";
      return <li key={row.sequence} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 py-2"><span><b>#{row.sequence}</b> · {new Date(row.createdAt).toLocaleTimeString("ru-RU")} · {detail} · <strong className={voided ? "text-red-300" : "text-emerald-300"}>{stateLabel}</strong></span>{event.kind === "knockout" && !voidedKnockouts.has(event.eventId) && <button disabled={noMutation} onClick={() => { const victim = entryName(event.eliminatedEntryId); const shares = event.shares.map(share => `${entryName(share.recipientEntryId)} — ${share.points}`).join(", "); if (window.confirm(`Отменить KO: выбыл ${victim}; распределение ${shares}. Зависимые события могут запретить отмену. Продолжить?`)) void submit({ eventId: createFloorControlUuid(), kind: "void_knockout", targetEventId: event.eventId }); }} className="min-h-9 rounded border border-red-500/50 px-2 text-red-200">Отменить KO</button>}{event.kind === "finish" && !voidedFinishes.has(event.eventId) && <button disabled={noMutation} onClick={() => window.confirm("Добавить аудируемую отмену завершения? Последовательные события могут запретить действие.") && void submit({ eventId: createFloorControlUuid(), kind: "void_finish", targetEventId: event.eventId })} className="min-h-9 rounded border border-red-500/50 px-2 text-red-200">Отменить завершение</button>}</li>;
    })}</ol><p className="mt-2 text-[11px] text-zinc-500">События append-only. Исправление — только явным void событием; повторная отправка использует тот же idempotency key. Закройте Shadow-сессию отдельно после симуляции.</p></section>
  </section>;
}
