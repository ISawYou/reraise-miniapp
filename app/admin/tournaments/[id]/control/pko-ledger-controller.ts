"use client";

import { useEffect, useSyncExternalStore } from "react";
import { fetchAdminJson } from "@/lib/client-request";
import type { PkoEvent, PkoSnapshot } from "@/lib/progressive-knockout-core";
import type { TournamentScoringRulesVersion } from "@/types/domain";
import { CURRENT_PKO_STARTING_BOUNTY, REBALANCED_PKO_STARTING_BOUNTY } from "@/lib/rating-scoring-rules";

export type PkoLedger = { revision: number; events: PkoEvent[]; snapshot: PkoSnapshot; duplicate?: boolean };
export type PendingPkoMutation = { event: PkoEvent; revision: number };
export type PkoMutationState = "idle" | "saving" | "uncertain" | "conflict" | "rejected";
export type PkoControllerState = {
  ledger: PkoLedger | null;
  mutation: PkoMutationState;
  pending: PendingPkoMutation | null;
  message: string;
  conflictReconciled: boolean;
  integrityConflict: boolean;
  quickKoVictimEntryId: string | null;
  koMode: "single" | "shared";
  recipientEntryId: string;
  selectedRecipientEntryIds: string[];
  shares: Record<string, string>;
  expanded: boolean;
};

const empty: PkoControllerState = {
  ledger: null,
  mutation: "idle",
  pending: null,
  message: "",
  conflictReconciled: false,
  integrityConflict: false,
  quickKoVictimEntryId: null,
  koMode: "single",
  recipientEntryId: "",
  selectedRecipientEntryIds: [],
  shares: {},
  expanded: false,
};

export function isPkoMutationBlocked(state: PkoControllerState): boolean {
  return state.mutation === "saving" || state.mutation === "uncertain" ||
    state.mutation === "conflict";
}

function normalized(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalized);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, normalized(item)]));
  }
  return value;
}

export function samePkoEventPayload(left: PkoEvent, right: PkoEvent, canonicalStartingBounty = CURRENT_PKO_STARTING_BOUNTY): boolean {
  if (left.eventId !== right.eventId) return false;
  const normalizeEvent = (event: PkoEvent, canonical: boolean): PkoEvent | null => {
    if (event.kind !== "entry") return event;
    const nominal = event.startingBounty ?? (canonical ? CURRENT_PKO_STARTING_BOUNTY : canonicalStartingBounty);
    if (nominal !== canonicalStartingBounty) return null;
    // The server adds this immutable, version-specific field when persisting
    // an entry. Older client payloads omit it; compare against the
    // server-authoritative nominal while still rejecting any differing value.
    return { ...event, startingBounty: canonicalStartingBounty };
  };
  const normalizedLeft = normalizeEvent(left, true);
  const normalizedRight = normalizeEvent(right, false);
  return normalizedLeft !== null && normalizedRight !== null &&
    JSON.stringify(normalized(normalizedLeft)) === JSON.stringify(normalized(normalizedRight));
}

function eventMatch(ledger: PkoLedger, expected: PkoEvent, canonicalStartingBounty: number): "same" | "different" | "absent" {
  const found = ledger.events.find(event => event.eventId === expected.eventId);
  return !found ? "absent" : samePkoEventPayload(found, expected, canonicalStartingBounty) ? "same" : "different";
}

function statusOf(error: unknown): number | undefined {
  return typeof error === "object" && error !== null && "status" in error && typeof error.status === "number"
    ? error.status : undefined;
}

class PkoLedgerController {
  private state: PkoControllerState = empty;
  private listeners = new Set<() => void>();
  private locked = false;
  private loaded = false;
  private loadingCount = 0;
  private changed?: () => void;
  private writeEpoch = 0;
  private acceptedEpoch = -1;
  private mutationInFlight = false;
  private startingBounty = CURRENT_PKO_STARTING_BOUNTY;

  constructor(private readonly tournamentId: string) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  getSnapshot = () => this.state;
  configure = (locked: boolean, changed?: () => void, startingBounty = CURRENT_PKO_STARTING_BOUNTY) => {
    this.locked = locked;
    if (changed) this.changed = changed;
    this.startingBounty = startingBounty;
  };
  private update(patch: Partial<PkoControllerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }
  private url() { return `/api/admin/tournaments/${this.tournamentId}/pko-ledger`; }

  private acceptLedger(ledger: PkoLedger, requestEpoch: number): boolean {
    if (requestEpoch !== this.writeEpoch) return false;
    const currentRevision = this.state.ledger?.revision ?? -1;
    if (ledger.revision < currentRevision) return this.acceptedEpoch === this.writeEpoch;
    this.loaded = true;
    this.acceptedEpoch = requestEpoch;
    if (ledger.revision > currentRevision) this.update({ ledger });
    return true;
  }

  private async getCanonical(): Promise<{ ledger: PkoLedger | null; fresh: boolean }> {
    const requestEpoch = this.writeEpoch;
    try {
      const received = await fetchAdminJson<PkoLedger>(this.url(), undefined, { retries: 0 });
      const fresh = this.acceptLedger(received, requestEpoch);
      return { ledger: fresh ? this.state.ledger : null, fresh };
    } catch (error) {
      if (this.state.mutation !== "uncertain" && this.state.mutation !== "conflict") {
        this.update({ message: error instanceof Error ? error.message : "Не удалось прочитать журнал PKO" });
      }
      return { ledger: null, fresh: false };
    }
  }

  async load(preserveNotice = true) {
    this.loadingCount += 1;
    const result = await this.getCanonical();
    this.loadingCount -= 1;
    if (!result.fresh || !result.ledger) return null;

    const pending = this.state.pending;
    if (pending && this.state.mutation === "uncertain") {
      const match = eventMatch(result.ledger, pending.event, this.startingBounty);
      if (match === "same") {
        this.update({ mutation: "idle", pending: null, message: "Операция подтверждена журналом.", conflictReconciled: false });
        this.changed?.();
      } else if (match === "different") {
        this.update({ mutation: "conflict", pending: null, conflictReconciled: true, integrityConflict: true,
          message: "В журнале уже есть такой eventId с другим содержимым. Операции остановлены; требуется разбор администратором." });
      } else if (!preserveNotice) {
        this.update({ message: "Событие не найдено в каноническом журнале. Повтор отправит исходное событие без изменений." });
      }
    } else if (this.state.mutation === "conflict") {
      this.update({ conflictReconciled: true });
    } else if (!preserveNotice && this.state.mutation === "idle") {
      this.update({ message: "" });
    }
    return result.ledger;
  }

  ensureLoaded() { if (!this.loaded && this.loadingCount === 0) void this.load(false); }

  private setVictim(victimEntryId: string | null) {
    if (this.state.quickKoVictimEntryId === victimEntryId) return;
    this.update({ quickKoVictimEntryId: victimEntryId, koMode: "single", recipientEntryId: "", selectedRecipientEntryIds: [], shares: {} });
  }
  beginQuickKo(victimEntryId: string) {
    const entry = this.state.ledger?.snapshot.entries.find(item => item.entryId === victimEntryId && item.status === "active");
    if (isPkoMutationBlocked(this.state) || this.state.mutation === "saving" || this.locked || !entry || this.state.ledger?.snapshot.finished) return false;
    const changed = this.state.quickKoVictimEntryId !== victimEntryId;
    this.setVictim(victimEntryId);
    this.update({ expanded: true, message: "", ...(changed ? { koMode: "single" as const, recipientEntryId: "", selectedRecipientEntryIds: [], shares: {} } : {}) });
    return true;
  }
  selectQuickKoVictim(victimEntryId: string | null) { this.setVictim(victimEntryId); }
  setKoMode(koMode: "single" | "shared") { this.update({ koMode, recipientEntryId: "", selectedRecipientEntryIds: [], shares: {} }); }
  setKoRecipient(recipientEntryId: string) { this.update({ recipientEntryId }); }
  setKoShare(entryId: string, value: string) { this.update({ shares: { ...this.state.shares, [entryId]: value } }); }
  toggleKoRecipient(entryId: string, selected: boolean) {
    this.update({
      selectedRecipientEntryIds: selected ? [...new Set([...this.state.selectedRecipientEntryIds, entryId])] : this.state.selectedRecipientEntryIds.filter(id => id !== entryId),
      shares: selected ? this.state.shares : Object.fromEntries(Object.entries(this.state.shares).filter(([id]) => id !== entryId)),
    });
  }
  toggleExpanded() { this.update({ expanded: !this.state.expanded }); }
  notify(message: string) { if (!isPkoMutationBlocked(this.state)) this.update({ message }); }
  closeQuickKo() { if (!isPkoMutationBlocked(this.state)) this.setVictim(null); }

  async append(event: PkoEvent, retry = false) {
    const state = this.state;
    if (this.locked || this.mutationInFlight) return false;
    if (retry) {
      if (state.mutation !== "uncertain" || !state.pending) return false;
    } else {
      if (state.mutation !== "idle" && state.mutation !== "rejected") return false;
      if (!state.ledger || (state.ledger.snapshot.finished && event.kind !== "void_finish")) return false;
      if (event.kind === "entry" && state.ledger.snapshot.entries.some(entry => entry.playerId === event.playerId && entry.status === "active")) {
        this.update({ mutation: "rejected", message: "У игрока уже есть активный вход. Сначала проверьте журнал." });
        return false;
      }
    }

    const pending = retry ? state.pending! : { event, revision: state.ledger!.revision };
    this.mutationInFlight = true;
    this.writeEpoch += 1;
    this.update({ mutation: "saving", pending, message: "", conflictReconciled: false, integrityConflict: false, expanded: true });
    try {
      const response = await fetchAdminJson<PkoLedger>(this.url(), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: pending.revision, event: pending.event }),
      }, { retries: 0 });
      const fresh = this.acceptLedger(response, this.writeEpoch);
      const current = fresh ? this.state.ledger : null;
      if (current && eventMatch(current, pending.event, this.startingBounty) === "same") {
        this.update({ mutation: "idle", pending: null, message: "", quickKoVictimEntryId: null, koMode: "single", recipientEntryId: "", selectedRecipientEntryIds: [], shares: {} });
        this.changed?.();
        return true;
      }
      const canonical = await this.getCanonical();
      const match = canonical.ledger ? eventMatch(canonical.ledger, pending.event, this.startingBounty) : "absent";
      if (match === "same") {
        this.update({ mutation: "idle", pending: null, message: "Операция подтверждена каноническим журналом.", quickKoVictimEntryId: null, koMode: "single", recipientEntryId: "", selectedRecipientEntryIds: [], shares: {} });
        this.changed?.();
        return true;
      }
      this.update({ mutation: "conflict", pending: null, conflictReconciled: canonical.fresh, integrityConflict: match === "different",
        message: match === "different"
          ? "Сервер подтвердил запрос, но eventId найден с другим содержимым. Операции остановлены; требуется разбор администратором."
          : "Ответ сервера не содержит отправленное событие. Обновите журнал и проверьте результат перед продолжением." });
      return false;
    } catch (error) {
      const status = statusOf(error);
      const canonical = await this.getCanonical();
      const match = canonical.ledger ? eventMatch(canonical.ledger, pending.event, this.startingBounty) : "absent";
      if (match === "same") {
        this.update({ mutation: "idle", pending: null, message: "Операция подтверждена журналом.", quickKoVictimEntryId: null, koMode: "single", recipientEntryId: "", selectedRecipientEntryIds: [], shares: {} });
        this.changed?.();
        return true;
      }
      if (match === "different") {
        this.update({ mutation: "conflict", pending: null, conflictReconciled: canonical.fresh, integrityConflict: true,
          message: "В журнале уже есть такой eventId с другим содержимым. Операции остановлены; требуется разбор администратором." });
      } else if (status === 409) {
        this.update({ mutation: "conflict", pending: null, conflictReconciled: canonical.fresh, integrityConflict: false,
          message: canonical.fresh
            ? `${(error as Error).message}. Получен актуальный журнал; сверьте его и подтвердите новое действие.`
            : `${(error as Error).message}. Сверка пока не получена; действия останутся заблокированы.` });
      } else if (status !== undefined && status >= 400 && status < 500) {
        this.update({ mutation: "rejected", pending: null, conflictReconciled: false, integrityConflict: false,
          message: `${(error as Error).message}. Сервер отклонил действие; исправьте данные и повторите его вручную.` });
      } else {
        this.update({ mutation: "uncertain", pending, conflictReconciled: false, integrityConflict: false,
          message: `${(error as Error).message}. Результат не подтверждён. Другие KO не изменены; действия заблокированы; повтор отправит то же событие.` });
      }
      return false;
    } finally {
      this.mutationInFlight = false;
    }
  }

  retryUncertain() { const pending = this.state.pending; return pending ? this.append(pending.event, true) : Promise.resolve(false); }
  clearConflict() {
    if (this.state.mutation === "conflict" && this.state.conflictReconciled && !this.state.integrityConflict) {
      this.update({ mutation: "idle", message: "", conflictReconciled: false });
    }
  }
}

const controllers = new Map<string, PkoLedgerController>();
export function resetPkoLedgerControllersForTests() { controllers.clear(); }
export function getPkoLedgerController(id: string) {
  let controller = controllers.get(id);
  if (!controller) { controller = new PkoLedgerController(id); controllers.set(id, controller); }
  return controller;
}
export function usePkoLedgerController(id: string, locked = false, onChanged?: () => void, enabled = true, scoringRulesVersion: TournamentScoringRulesVersion = "current") {
  const controller = getPkoLedgerController(id);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const startingBounty = scoringRulesVersion === "bounty_rebalance_v1" ? REBALANCED_PKO_STARTING_BOUNTY : CURRENT_PKO_STARTING_BOUNTY;
  useEffect(() => { controller.configure(locked || !enabled, onChanged, startingBounty); if (enabled) controller.ensureLoaded(); }, [controller, locked, onChanged, enabled, startingBounty]);
  return { controller, state };
}
