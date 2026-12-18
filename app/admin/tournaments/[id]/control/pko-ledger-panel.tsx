"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFloorControlUuid } from "@/lib/floor-control-uuid";
import { effectivePkoEvents, planPkoKnockoutCorrection, replayPkoEvents, splitPkoBounty, type PkoEvent } from "@/lib/progressive-knockout-core";
import { isPkoMutationBlocked, usePkoLedgerController } from "./pko-ledger-controller";
import type { TournamentScoringRulesVersion } from "@/types/domain";
import { REBALANCED_PKO_STARTING_BOUNTY } from "@/lib/rating-scoring-rules";

type Roster = { id: string; name: string; status: string; arrived: boolean; eliminated: boolean; rebuys: number };
type Props = { id: string; players: Roster[]; locked: boolean; onChanged: () => void; scoringRulesVersion?: TournamentScoringRulesVersion };
type KnockoutHistoryItem = {
  event: Extract<PkoEvent, { kind: "knockout" }>;
  knockoutNumber: number;
  victimName: string;
  bounty: number;
  recipientRows: { entryId: string; name: string; points: number }[];
  correctedReason?: string;
};
export function PkoLedgerPanel({ id, players, locked, onChanged, scoringRulesVersion = "current" }: Props) {
  const { controller, state } = usePkoLedgerController(id, locked, onChanged, true, scoringRulesVersion);
  const sectionRef = useRef<HTMLElement>(null);
  const ledger = state.ledger;
  const busy = state.mutation === "saving";
  const blocked = isPkoMutationBlocked(state) || busy;
  const message = state.message;
  const [entryPlayerId, setEntryPlayerId] = useState("");
  const expanded=state.expanded;
  const victimId=state.quickKoVictimEntryId??"";
  const shares=state.shares;
  const koMode=state.koMode;
  const recipientEntryId=state.recipientEntryId;
  const [playerSearch, setPlayerSearch] = useState("");
  const [correctionTargetId, setCorrectionTargetId] = useState<string | null>(null);
  const [correctionRecipientId, setCorrectionRecipientId] = useState("");
  const [correctionShareInputs, setCorrectionShareInputs] = useState<Record<string, string>>({});
  const [correctionReason, setCorrectionReason] = useState("");
  const selectedRecipients=state.selectedRecipientEntryIds;
  const name = useCallback((id: string) => players.find(p => p.id === id)?.name ?? id, [players]);
  const reload = useCallback(() => controller.load(true), [controller]);
  const snapshot = ledger?.snapshot;
  useEffect(() => {
    if (state.quickKoVictimEntryId) sectionRef.current?.scrollIntoView?.({ block: "start" });
  }, [state.quickKoVictimEntryId]);
  const active = useMemo(() => snapshot?.entries.filter(e => e.status === "active") ?? [], [snapshot]);
  const victim = active.find(e => e.entryId === victimId);
  const recipients = active.filter(e => e.entryId !== victimId);
  const candidates = players.filter(p => p.arrived && ["registered", "attended"].includes(p.status) &&
    !active.some(e => e.playerId === p.id));
  const allocated = Object.values(shares).reduce((sum, s) => sum + (s.trim() && Number.isSafeInteger(Number(s)) && Number(s) > 0 ? Number(s) : 0), 0);
  const voided = new Set(snapshot?.voidedKnockoutIds ?? []);
  const winner = active.length === 1 ? active[0] : null;
  async function send(event: PkoEvent, retry = false) {
    const success = retry ? await controller.retryUncertain() : await controller.append(event);
    if (success) { setEntryPlayerId(""); setPlayerSearch(""); }
  }
  function addEntry() {
    if (!candidates.find(p => p.id === entryPlayerId)) return controller.notify("Выберите игрока без активного входа, отмеченного «Пришёл»");
    void send({ kind: "entry", eventId: createFloorControlUuid(), entryId: createFloorControlUuid(), playerId: entryPlayerId });
  }
  function knockOut() {
    if (!victim) return;
    if (koMode === "single" && !recipients.some(entry => entry.entryId === recipientEntryId)) return controller.notify("Получатель больше не активен. Обновите журнал и выберите заново.");
    const allocation = koMode === "single"
      ? recipientEntryId ? [{ recipientEntryId, points: victim.bounty }] : []
      : recipients.filter(e => selectedRecipients.includes(e.entryId)).flatMap(e => {
      const value = shares[e.entryId];
      return value == null || value.trim() === "" ? [] : [{ recipientEntryId: e.entryId, points: Number(value) }];
    });
    if (!allocation.length || allocation.some(s => !Number.isSafeInteger(s.points) || s.points <= 0) ||
      allocation.reduce((sum, s) => sum + s.points, 0) !== victim.bounty) {
      return controller.notify("Укажите получателя и распределите ровно " + victim.bounty + " очков баунти.");
    }
    const description = allocation.map(share => {
      const entry = active.find(item => item.entryId === share.recipientEntryId);
      const split = splitPkoBounty(share.points);
      return `${name(entry?.playerId ?? share.recipientEntryId)}: ${share.points} всего · ${split.earnedPoints} рейтинговых · +${split.growingBounty} к баунти · итог ${Number(entry?.bounty ?? 0) + split.growingBounty}`;
    }).join("\n");
    if (!window.confirm(`Кого выбили: ${name(victim.playerId)}\nБаунти: ${victim.bounty}\n${description}\nЗаписать KO?`)) return;
    void send({ kind: "knockout", eventId: createFloorControlUuid(), eliminatedEntryId: victim.entryId, shares: allocation });
  }
  const entryNames = new Map((ledger?.events ?? [])
    .filter((event): event is Extract<PkoEvent, { kind: "entry" }> => event.kind === "entry")
    .map(event => [event.entryId, players.find(player => player.id === event.playerId)?.name ?? `ID игрока ${event.playerId}`] as const));
  const historyName = (entryId: string) => entryNames.get(entryId) ?? `ID входа ${entryId}`;
  const correctionByTarget = new Map<string, string>();
  for (const event of ledger?.events ?? []) if (event.kind === "correct_knockouts") {
    for (const correction of event.corrections) correctionByTarget.set(correction.targetEventId, event.reason);
  }
  const knockoutHistory: KnockoutHistoryItem[] = effectivePkoEvents(ledger?.events ?? []).flatMap((event, eventIndex, events) => {
    if (event.kind !== "knockout") return [];
    const knockoutNumber = events.slice(0, eventIndex + 1).filter(item => item.kind === "knockout").length;
    const victimEntry = events.slice(0, eventIndex).find(item => item.kind === "entry" && item.entryId === event.eliminatedEntryId);
    const recipientRows = event.shares.map(share => ({
      entryId: share.recipientEntryId,
      name: historyName(share.recipientEntryId),
      points: share.points,
    }));
    return [{
      event,
      knockoutNumber,
      victimName: victimEntry?.kind === "entry" ? players.find(player => player.id === victimEntry.playerId)?.name ?? `ID игрока ${victimEntry.playerId}` : `ID входа ${event.eliminatedEntryId}`,
      bounty: recipientRows.reduce((sum, share) => sum + share.points, 0),
      recipientRows,
      correctedReason: correctionByTarget.get(event.eventId),
    }];
  });
  const correctionTargetIndex = correctionTargetId ? (ledger?.events.findIndex(event => event.eventId === correctionTargetId) ?? -1) : -1;
  const effectiveEvents = useMemo(() => effectivePkoEvents(ledger?.events ?? []), [ledger?.events]);
  const correctionTargetEvent = correctionTargetIndex >= 0 ? effectiveEvents[correctionTargetIndex] : null;
  const correctionBefore = correctionTargetIndex > 0 ? replayPkoEvents(effectiveEvents.slice(0, correctionTargetIndex)) : null;
  const correctionVictim = correctionTargetEvent?.kind === "knockout"
    ? correctionBefore?.entries.find(entry => entry.entryId === correctionTargetEvent.eliminatedEntryId)
    : null;
  const correctionVictimBounty = correctionVictim?.bounty ?? 0;
  const correctionChoices = correctionBefore?.entries.filter(entry => entry.status === "active" && entry.entryId !== correctionVictim?.entryId) ?? [];
  const correctionShares = correctionTargetEvent?.kind === "knockout"
    ? correctionTargetEvent.shares.length === 1
      ? correctionRecipientId ? [{ recipientEntryId: correctionRecipientId, points: correctionVictimBounty }] : []
      : Object.entries(correctionShareInputs).flatMap(([recipientEntryId, raw]) => raw.trim() ? [{ recipientEntryId, points: Number(raw) }] : [])
    : [];
  const correctionPlan = (() => {
    if (!ledger || !correctionTargetId || !correctionReason.trim() || !correctionShares.length) return { plan: null, error: "Укажите получателя и причину исправления." };
    try {
      return { plan: planPkoKnockoutCorrection({ events: ledger.events, targetEventId: correctionTargetId, eventId: createFloorControlUuid(), reason: correctionReason.trim(), shares: correctionShares }), error: "" };
    } catch (error) {
      return { plan: null, error: error instanceof Error ? error.message : "Невозможно безопасно пересчитать зависимые события." };
    }
  })();
  const correctionChanges = correctionPlan.plan?.event.corrections ?? [];
  const correctionPlayerDeltas = correctionPlan.plan && ledger ? correctionPlan.plan.snapshot.players.flatMap(after => {
    const before = ledger.snapshot.players.find(item => item.playerId === after.playerId);
    const delta = after.totalPkoRatingPoints - (before?.totalPkoRatingPoints ?? 0);
    return delta ? [{ playerId: after.playerId, delta }] : [];
  }) : [];
  function beginCorrection(item: KnockoutHistoryItem) {
    setCorrectionTargetId(item.event.eventId);
    setCorrectionRecipientId("");
    setCorrectionShareInputs({});
    setCorrectionReason("");
  }
  function cancelCorrection() {
    setCorrectionTargetId(null);
    setCorrectionRecipientId("");
    setCorrectionShareInputs({});
    setCorrectionReason("");
  }
  function confirmCorrection() {
    if (!correctionPlan.plan) return;
    const summary = correctionChanges.map(change => {
      const historyItem = knockoutHistory.find(candidate => candidate.event.eventId === change.targetEventId);
      return `KO #${historyItem?.knockoutNumber ?? "?"}: ${change.shares.map(share => `${historyName(share.recipientEntryId)} ${share.points}`).join(", ")}`;
    }).join("\n");
    if (!window.confirm(`Проверьте полный пересчёт зависимых KO.\n\n${summary}\n\nДобавить append-only исправление в журнал? Исходные события сохраняются.`)) return;
    void send(correctionPlan.plan.event);
    cancelCorrection();
  }
  function confirmUndo(item: KnockoutHistoryItem) {
    const recipients = item.recipientRows.map(share => `${share.name} — ${share.points} очков`).join("\n");
    const description = item.recipientRows.length === 1
      ? `${item.recipientRows[0].name} выбил ${item.victimName}`
      : `Выбыл ${item.victimName}\nПолучатели:\n${recipients}`;
    const confirmed = window.confirm([
      `Отменить KO #${item.knockoutNumber}?`, description, `${item.bounty} очков`,
      "Зависимые последующие события могут заблокировать отмену.",
    ].join("\n"));
    if (confirmed) void send({ kind: "void_knockout", eventId: createFloorControlUuid(), targetEventId: item.event.eventId });
  }
  return <section ref={sectionRef} aria-label="Журнал Progressive Knockout" data-pko-ledger data-expanded={expanded} className="my-6 rounded-xl border border-amber-700 bg-zinc-900 p-4 text-zinc-100">
      <div className="mb-4 flex flex-wrap justify-between gap-3">
      <div><h2 className="text-lg font-bold text-amber-200">PROGRESSIVE KNOCKOUT · журнал</h2>
        <p className="text-sm text-zinc-400">{scoringRulesVersion === "bounty_rebalance_v1" ? REBALANCED_PKO_STARTING_BOUNTY : 6} очков за вход · 50% KO в рейтинг, 50% увеличивает баунти (остаток в баунти)</p></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={expanded} aria-controls={`pko-ledger-content-${id}`} className="rounded border border-amber-600 px-3 py-1 text-sm text-amber-200" onClick={() => controller.toggleExpanded()}>
          {expanded ? "Свернуть журнал PKO" : "Показать журнал PKO"}
        </button>
        <button type="button" className="rounded border border-zinc-500 px-3 py-1 text-sm" onClick={() => void reload()} disabled={busy}>Обновить</button>
      </div>
    </div>
    <div id={`pko-ledger-content-${id}`} hidden={!expanded}>
      {message && <div role="alert" className="mb-3 rounded bg-red-950 p-3 text-red-200"><p>{message}</p>{state.pending && state.mutation === "uncertain" && <button type="button" disabled={busy} className="mt-2 rounded border border-red-300 px-3 py-1" onClick={() => void send(state.pending!.event, true)}>Повторить то же событие</button>}{state.mutation === "conflict" && !state.integrityConflict && (state.conflictReconciled
        ? <button type="button" className="mt-2 ml-2 rounded border border-zinc-300 px-3 py-1" onClick={() => controller.clearConflict()}>Сверил, продолжить</button>
        : <button type="button" className="mt-2 ml-2 rounded border border-zinc-300 px-3 py-1" onClick={() => void reload()}>Обновить журнал для сверки</button>)}</div>}
      {!snapshot ? <p>Чтение журнала…</p> : <>
      <div className="mb-3 grid gap-2 text-sm sm:grid-cols-4">
        <span>Версия: <strong>{ledger?.revision}</strong></span>
        <span>В игре: <strong>{active.length}</strong></span>
        <span>Всего баунти: <strong>{snapshot.totalBountyCreated}</strong></span>
        <span>В рейтинг / осталось: <strong>{snapshot.distributedRatingPoints} / {snapshot.outstandingBounty}</strong></span>
      </div>
      {blocked && <p role="status" className="mb-3 rounded border border-amber-700 bg-amber-950/40 p-2 text-sm text-amber-200">PKO-действия временно заблокированы до сверки текущей операции.</p>}
      {!locked && !snapshot.finished && <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded border border-zinc-700 p-3">
          <h3 className="mb-2 font-semibold">Первый вход / повторный вход</h3>
          <select aria-label="Игрок PKO для нового входа" disabled={blocked} className="w-full rounded bg-zinc-800 p-2" value={entryPlayerId} onChange={e => setEntryPlayerId(e.target.value)}>
            <option value="">Выбрать игрока</option>
            {candidates.map(p => <option key={p.id} value={p.id}>{p.name} · {p.rebuys ? "повторный вход" : "первый вход"}</option>)}
          </select>
          <button className="mt-2 rounded bg-amber-600 px-3 py-2 font-semibold text-black disabled:opacity-50" disabled={blocked || !candidates.length} onClick={addEntry}>Зафиксировать вход (баунти {scoringRulesVersion === "bounty_rebalance_v1" ? REBALANCED_PKO_STARTING_BOUNTY : 6})</button>
          <p className="mt-2 text-xs text-zinc-400">Входы в общей таблице обновляются автоматически. Сначала отметьте «Пришёл».</p>
        </div>
        <div className="rounded border border-zinc-700 p-3">
          <h3 className="mb-2 font-semibold">Нокаут</h3>
          <label className="mb-2 block text-sm">Режим<select aria-label="Режим нокаута" disabled={blocked} className="ml-2 rounded bg-zinc-800 p-2" value={koMode} onChange={e => controller.setKoMode(e.target.value as "single" | "shared")}><option value="single">Обычный KO</option><option value="shared">Совместный нокаут</option></select></label>
          <select aria-label="Выбывший вход PKO" disabled={blocked} className="w-full rounded bg-zinc-800 p-2" value={victimId} onChange={e => {controller.selectQuickKoVictim(e.target.value||null);if(state.quickKoVictimEntryId) sectionRef.current?.scrollIntoView?.({block:"start"});setPlayerSearch("");}}>
            <option value="">Кого выбили?</option>
            {active.map(e => <option key={e.entryId} value={e.entryId}>{name(e.playerId)} · {e.bounty} очков</option>)}
          </select>
          {victim && <>
            <p className="mt-2 text-xs text-zinc-400">Баунти выбывшего: {victim.bounty} · рейтинг KO: {splitPkoBounty(victim.bounty).earnedPoints}</p>
            <input aria-label="Поиск получателя KO" disabled={blocked} className="mt-2 w-full rounded bg-zinc-800 p-2" placeholder="Найти игрока" value={playerSearch} onChange={e => setPlayerSearch(e.target.value)} />
            {koMode === "single" ? <>
              <select aria-label="Получатель KO" disabled={blocked} className="mt-2 w-full rounded bg-zinc-800 p-2" value={recipientEntryId} onChange={e => controller.setKoRecipient(e.target.value)}><option value="">Выбрать выбившего игрока</option>{recipients.filter(e => name(e.playerId).toLocaleLowerCase().includes(playerSearch.toLocaleLowerCase())).map(e => <option key={e.entryId} value={e.entryId}>{name(e.playerId)} · после KO {e.bounty + splitPkoBounty(victim.bounty).growingBounty}</option>)}</select>
              {recipientEntryId && <p className="mt-2 rounded bg-zinc-800 p-2 text-sm">Весь баунти {victim.bounty} → {name(active.find(e => e.entryId === recipientEntryId)?.playerId ?? recipientEntryId)} · рейтинг +{splitPkoBounty(victim.bounty).earnedPoints} · баунти +{splitPkoBounty(victim.bounty).growingBounty}</p>}
            </> : <>
              {recipients.filter(e => name(e.playerId).toLocaleLowerCase().includes(playerSearch.toLocaleLowerCase())).map(e => <label className="mt-2 flex items-center gap-2 text-sm" key={e.entryId}><input disabled={blocked} aria-label={"Получатель совместного KO " + name(e.playerId)} type="checkbox" checked={selectedRecipients.includes(e.entryId)} onChange={event => controller.toggleKoRecipient(e.entryId, event.target.checked)}/><span className="min-w-0 flex-1">{name(e.playerId)} · баунти {e.bounty}</span>{selectedRecipients.includes(e.entryId) && <input disabled={blocked} aria-label={"Доля KO " + name(e.playerId)} type="number" min="1" max={victim.bounty} step="1" className="w-24 rounded bg-zinc-800 p-2" value={shares[e.entryId] ?? ""} onChange={v => controller.setKoShare(e.entryId, v.target.value)}/>}</label>)}
              <p className={allocated === victim.bounty ? "mt-2 text-emerald-300" : "mt-2 text-amber-300"}>Распределено: {allocated} / {victim.bounty} · остаток {victim.bounty - allocated}</p>
            </>}
          </>}
          <button className="mt-2 rounded bg-amber-600 px-3 py-2 font-semibold text-black disabled:opacity-50" disabled={blocked || !victim || !recipients.length || (koMode === "single" ? !recipientEntryId : allocated !== victim.bounty)} onClick={knockOut}>Записать KO</button>
          <p className="mt-2 text-xs text-zinc-400">После окончательного вылета отметьте игрока «Выбыл» в общей таблице.</p>
        </div>
        <div className="rounded border border-zinc-700 p-3">
          <h3 className="mb-2 font-semibold">Бонус победителя</h3>
          <p className="text-sm">{winner ? name(winner.playerId) + " · " + winner.bounty + " очков" : "Нужен один оставшийся активный вход."}</p>
          <button className="mt-2 rounded bg-emerald-700 px-3 py-2 disabled:opacity-50" disabled={blocked || !winner} onClick={() => {
            if (winner && window.confirm("Начислить оставшиеся " + winner.bounty + " очков победителю?")) {
              void send({ kind: "finish", eventId: createFloorControlUuid(), winnerEntryId: winner.entryId });
            }
          }}>Начислить и закрыть журнал</button>
          <p className="mt-2 text-xs text-zinc-400">Затем проверьте места и рейтинг в стандартном завершении турнира ниже.</p>
        </div>
      </div>}
      <div className="mb-4 overflow-x-auto">
        <table className="w-full min-w-[450px] text-left text-sm"><thead><tr className="border-b border-zinc-700">
          <th className="p-2">Игрок</th><th className="p-2">Статус входа</th><th className="p-2">Баунти</th>
          <th className="p-2">Очки KO</th><th className="p-2">Бонус победителя</th>
        </tr></thead><tbody>
          {snapshot.entries.map(e => <tr className="border-b border-zinc-800" key={e.entryId}>
            <td className="p-2">{name(e.playerId)}<small className="block text-zinc-500">{e.entryId.slice(0, 8)}</small></td>
            <td className="p-2">{e.status === "active" ? "В игре" : e.status === "winner" ? "Победитель" : "Выбыл"}</td>
            <td className="p-2">{e.bounty}</td><td className="p-2">{e.earnedKoPoints}</td><td className="p-2">{e.winnerBountyPoints}</td>
          </tr>)}
        </tbody></table>
      </div>
      <div className="mb-4 rounded border border-zinc-700 p-3" data-ko-history>
        <h3 className="mb-2 font-semibold text-amber-200">История нокаутов</h3>
        {!knockoutHistory.length ? <p className="text-sm text-zinc-400">Нокаутов пока нет.</p> : <ol className="grid gap-2">
          {knockoutHistory.map(item => {
            const isVoided = voided.has(item.event.eventId);
            return <li key={item.event.eventId} data-ko-event-id={item.event.eventId} className="rounded border border-zinc-800 p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <strong>KO #{item.knockoutNumber}</strong>
                  <p className="mt-1">{item.recipientRows.length === 1 ? `${item.recipientRows[0].name} выбил ${item.victimName}` : `Выбыл ${item.victimName}`}</p>
                  <p className="text-zinc-300">{item.bounty} очков</p>
                  {item.correctedReason && <p className="mt-1 text-xs text-amber-300">Исправлено append-only: {item.correctedReason}</p>}
                  {item.recipientRows.length > 1 && <div className="mt-1 text-zinc-400">Получатели: {item.recipientRows.map(share => <span className="mr-3 inline-block" key={share.entryId}>{share.name} — {share.points} очков</span>)}</div>}
                </div>
                <div className="flex items-center gap-2">
                  <span className={isVoided ? "rounded bg-zinc-700 px-2 py-1 text-xs text-zinc-300" : "rounded bg-emerald-950 px-2 py-1 text-xs text-emerald-300"}>{isVoided ? "Отменён" : "Активен"}</span>
                  {!locked && !snapshot.finished && !isVoided && !item.correctedReason && <>
                    <button type="button" disabled={blocked || !!correctionTargetId} className="rounded border border-amber-600 px-3 py-1 text-sm text-amber-200 disabled:opacity-50" onClick={() => confirmUndo(item)}>Отменить KO</button>
                    <button type="button" disabled={blocked || !!correctionTargetId} className="rounded border border-sky-600 px-3 py-1 text-sm text-sky-200 disabled:opacity-50" onClick={() => beginCorrection(item)}>Исправить получателя нокаута</button>
                  </>}
                </div>
              </div>
              {correctionTargetId === item.event.eventId && <div className="mt-3 grid gap-2 rounded border border-sky-800 bg-sky-950/30 p-3" data-ko-correction-editor>
                <h4 className="font-semibold text-sky-200">Исправить получателя KO #{item.knockoutNumber}</h4>
                {correctionTargetEvent?.kind === "knockout" && correctionTargetEvent.shares.length === 1 ? <label className="text-sm">Новый получатель
                  <select aria-label="Новый получатель KO" className="mt-1 w-full rounded bg-zinc-800 p-2" value={correctionRecipientId} onChange={event => setCorrectionRecipientId(event.target.value)}><option value="">Выбрать игрока</option>{correctionChoices.map(entry => <option key={entry.entryId} value={entry.entryId}>{name(entry.playerId)} · {entry.bounty} баунти в тот момент</option>)}</select>
                </label> : correctionChoices.map(entry => <label key={entry.entryId} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1">{name(entry.playerId)} · баунти {entry.bounty}</span><input aria-label={`Новая доля ${name(entry.playerId)}`} type="number" min="0" step="1" className="w-24 rounded bg-zinc-800 p-2" value={correctionShareInputs[entry.entryId] ?? ""} onChange={event => setCorrectionShareInputs(current => ({ ...current, [entry.entryId]: event.target.value }))} /></label>)}
                <label className="text-sm">Причина <input aria-label="Причина исправления KO" className="mt-1 w-full rounded bg-zinc-800 p-2" maxLength={500} value={correctionReason} onChange={event => setCorrectionReason(event.target.value)} /></label>
                {correctionPlan.plan ? <div className="rounded bg-zinc-800 p-3 text-sm" data-ko-correction-preview>
                  <strong>Предварительный пересчёт</strong><p>Исправлено событий: {correctionChanges.length}; факты входов и выбытий сохраняются.</p>
                  <ul className="my-2 list-inside list-disc">{correctionChanges.map(change => {const historyItem = knockoutHistory.find(candidate => candidate.event.eventId === change.targetEventId); const previous = effectiveEvents.find(event => event.eventId === change.targetEventId); const from = previous?.kind === "knockout" ? previous.shares.map(share => `${historyName(share.recipientEntryId)} — ${share.points}`).join(", ") : ""; const to = change.shares.map(share => `${historyName(share.recipientEntryId)} — ${share.points}`).join(", "); return <li key={change.targetEventId}>KO #{historyItem?.knockoutNumber}: {from} → {to}</li>;})}</ul>
                  <p>Изменения PKO-очков: {correctionPlayerDeltas.map(change => `${name(change.playerId)} ${change.delta > 0 ? "+" : ""}${change.delta}`).join(" · ") || "нет"}</p>
                  <p>Баунти создано / начислено / осталось: {correctionPlan.plan.snapshot.totalBountyCreated} / {correctionPlan.plan.snapshot.distributedRatingPoints} / {correctionPlan.plan.snapshot.outstandingBounty}</p>
                </div> : <p role="status" className="text-sm text-amber-200">{correctionPlan.error}{correctionTargetEvent?.kind === "knockout" && correctionTargetEvent.shares.length > 1 && <span> Распределите ровно {correctionVictim?.bounty ?? 0} очков между получателями.</span>}</p>}
                <div className="flex gap-2"><button type="button" disabled={!correctionPlan.plan || blocked} className="rounded bg-sky-700 px-3 py-2 font-semibold disabled:opacity-50" onClick={confirmCorrection}>Подтвердить исправление и записать</button><button type="button" className="rounded border border-zinc-500 px-3 py-2" onClick={cancelCorrection}>Отмена</button></div>
              </div>}
            </li>;
          })}
        </ol>}
      </div>
      {snapshot.finished && <div className="rounded bg-emerald-950 p-3 text-emerald-200">
        <p>Журнал закрыт, все {snapshot.totalBountyCreated} очков баунти распределены. Проверьте места и завершите турнир.</p>
        {!locked && <button className="mt-2 rounded border border-amber-500 px-3 py-2 text-sm text-amber-200 disabled:opacity-50" disabled={blocked} onClick={() => {
          const undone = new Set(snapshot.voidedFinishIds);
          const finish = ledger?.events.slice().reverse().find(e => e.kind === "finish" && !undone.has(e.eventId));
          if (finish && window.confirm("Отменить ошибочное закрытие PKO-журнала? До официального завершения турнира баунти победителя вернётся в его активный стек.")) {
              void send({ kind: "void_finish", eventId: createFloorControlUuid(), targetEventId: finish.eventId });
          }
        }}>Отменить ошибочное закрытие журнала</button>}
      </div>}
      {state.quickKoVictimEntryId && <button type="button" className="mt-2 text-sm text-zinc-300 underline" onClick={() => controller.closeQuickKo()}>Закрыть быстрый KO</button>}
      </>}
    </div>
  </section>;
}
