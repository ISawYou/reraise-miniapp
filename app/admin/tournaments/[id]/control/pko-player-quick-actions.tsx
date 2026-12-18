"use client";

import { isPkoMutationBlocked, usePkoLedgerController } from "./pko-ledger-controller";
import { createFloorControlUuid } from "@/lib/floor-control-uuid";
import type { PkoEvent } from "@/lib/progressive-knockout-core";
import type { TournamentScoringRulesVersion } from "@/types/domain";

export type PkoQuickActionPlayer = { id: string; name: string; status: string; arrived: boolean };

export function getPkoActionEligibility(player: PkoQuickActionPlayer, locked: boolean, ledger: ReturnType<typeof usePkoLedgerController>["state"]["ledger"]) {
  if (locked) return { canAct: false, reason: "Турнир закрыт: действия PKO недоступны.", activeEntries: [] as NonNullable<typeof ledger>["snapshot"]["entries"] };
  if (!ledger) return { canAct: false, reason: "Журнал PKO загружается или недоступен.", activeEntries: [] as NonNullable<typeof ledger>["snapshot"]["entries"] };
  if (ledger.snapshot.finished) return { canAct: false, reason: "Журнал PKO завершён.", activeEntries: [] as typeof ledger.snapshot.entries };
  if (!(["registered", "attended"].includes(player.status))) return { canAct: false, reason: "Регистрация игрока не допускает действия PKO.", activeEntries: [] as typeof ledger.snapshot.entries };
  if (!player.arrived) return { canAct: false, reason: "Сначала отметьте приход игрока.", activeEntries: [] as typeof ledger.snapshot.entries };
  const activeEntries = ledger.snapshot.entries.filter(entry => entry.playerId === player.id && entry.status === "active");
  if (activeEntries.length > 1) return { canAct: false, reason: "Обнаружено больше одного активного входа. Остановите действия и проверьте журнал.", activeEntries };
  return { canAct: true, reason: "", activeEntries };
}

export function PkoPlayerQuickActions({
  tournamentId,
  player,
  locked,
  compact = false,
  scoringRulesVersion = "current",
}: {
  tournamentId: string;
  player: PkoQuickActionPlayer;
  locked: boolean;
  compact?: boolean;
  scoringRulesVersion?: TournamentScoringRulesVersion;
}) {
  const { controller, state } = usePkoLedgerController(tournamentId, locked, undefined, true, scoringRulesVersion);
  const ledger = state.ledger;
  const availability = getPkoActionEligibility(player, locked, ledger);
  const activeEntries = availability.activeEntries;
  const physicalEntries = ledger?.events.filter((event): event is Extract<PkoEvent, { kind: "entry" }> => event.kind === "entry" && event.playerId === player.id).length ?? 0;
  const pkoEntries = ledger?.snapshot.entries.filter(entry => entry.playerId === player.id) ?? [];
  const totalPoints = pkoEntries.reduce((sum, entry) => sum + entry.earnedKoPoints + entry.winnerBountyPoints, 0);
  const liveBounty = activeEntries.reduce((sum, entry) => sum + entry.bounty, 0);
  const mutationBlocked = isPkoMutationBlocked(state);
  const entryKind = physicalEntries ? "Повторный вход" : "Первый вход";
  const hasEntryInvariantIssue = activeEntries.length > 1;

  function addEntry() {
    if (!availability.canAct || activeEntries.length || mutationBlocked || state.mutation === "saving") return;
    void controller.append({ kind: "entry", eventId: createFloorControlUuid(), entryId: createFloorControlUuid(), playerId: player.id });
  }

  return <div data-pko-player-actions={player.id} data-pko-mobile-summary={!compact || undefined} data-compact={compact || undefined}>
    <span data-pko-player-summary>Входы {physicalEntries} · баунти {liveBounty} · очки KO {totalPoints}</span>
    {!availability.canAct || mutationBlocked || hasEntryInvariantIssue
      ? <span role="status" className="ml-2 text-xs text-amber-300">{!availability.canAct ? availability.reason : hasEntryInvariantIssue ? "Несколько активных входов: действия заблокированы." : state.mutation === "uncertain" ? "Действия заблокированы до сверки операции." : "Дождитесь актуального журнала."}</span>
      : activeEntries.length === 0
        ? <button type="button" data-pko-entry disabled={mutationBlocked || state.mutation === "saving"} className="ml-2 rounded border border-amber-700 px-2 py-1 text-xs disabled:opacity-50" onClick={addEntry}>{entryKind}</button>
        : <span className="ml-2 inline-flex flex-wrap gap-1">{activeEntries.map(entry => <button type="button" data-pko-ko key={entry.entryId} disabled={mutationBlocked || state.mutation === "saving"} className="rounded border border-amber-700 px-2 py-1 text-xs disabled:opacity-50" onClick={() => controller.beginQuickKo(entry.entryId)}>KO · {entry.bounty}</button>)}</span>}
  </div>;
}
