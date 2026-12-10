"use client";

import { useEffect, useSyncExternalStore } from "react";
import { fetchAdminJson } from "@/lib/client-request";
import type { PkoEvent, PkoSnapshot } from "@/lib/progressive-knockout-core";

export type PkoLedger = { revision: number; events: PkoEvent[]; snapshot: PkoSnapshot; duplicate?: boolean };
export type PendingPkoMutation = { event: PkoEvent; revision: number };
export type PkoMutationState = "idle" | "saving" | "uncertain" | "conflict";
export type PkoControllerState = {
  ledger: PkoLedger | null;
  mutation: PkoMutationState;
  pending: PendingPkoMutation | null;
  message: string;
  quickKoVictimEntryId: string | null;
  expanded: boolean;
};

const empty: PkoControllerState = { ledger: null, mutation: "idle", pending: null, message: "", quickKoVictimEntryId: null, expanded: false };

class PkoLedgerController {
  private state: PkoControllerState = empty;
  private listeners = new Set<() => void>();
  private locked = false;
  private loaded = false;
  private loading = false;
  private changed?: () => void;
  constructor(private readonly tournamentId: string) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  getSnapshot = () => this.state;
  configure = (locked: boolean, changed?: () => void) => { this.locked = locked; if (changed) this.changed = changed; };
  private update(patch: Partial<PkoControllerState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()); }
  private url() { return `/api/admin/tournaments/${this.tournamentId}/pko-ledger`; }
  async load(preserveNotice = true) {
    if (this.loading) return null;
    this.loading = true;
    try {
      const ledger = await fetchAdminJson<PkoLedger>(this.url(), undefined, { retries: 0 });
      this.loaded = true;
      const pending = this.state.pending;
      if (pending && ledger.events.some(event => event.eventId === pending.event.eventId)) {
        this.update({ ledger, mutation: "idle", pending: null, message: "Операция подтверждена журналом." });
        this.changed?.();
      } else {
        this.update({ ledger, ...(!preserveNotice && !pending ? { message: "" } : {}) });
      }
      return ledger;
    } catch (error) {
      this.update({ message: error instanceof Error ? error.message : "Не удалось прочитать журнал PKO" });
      return null;
    } finally { this.loading = false; }
  }
  ensureLoaded() { if (!this.loaded && !this.loading) void this.load(false); }
  beginQuickKo(victimEntryId: string) { if (this.state.mutation !== "idle" || this.locked) return; this.update({ quickKoVictimEntryId: victimEntryId, expanded: true, message: "" }); }
  selectQuickKoVictim(victimEntryId: string | null) { this.update({ quickKoVictimEntryId: victimEntryId }); }
  toggleExpanded() { this.update({ expanded: !this.state.expanded }); }
  notify(message: string) { if (this.state.mutation === "idle") this.update({ message }); }
  closeQuickKo() { if (this.state.mutation === "idle") this.update({ quickKoVictimEntryId: null }); }
  async append(event: PkoEvent, retry = false) {
    const state = this.state;
    if (this.locked || state.mutation === "saving") return false;
    if (retry) {
      if (state.mutation !== "uncertain" || !state.pending) return false;
    } else if (state.mutation !== "idle" || !state.ledger || (state.ledger.snapshot.finished && event.kind !== "void_finish")) return false;
    const pending = retry ? state.pending! : { event, revision: state.ledger!.revision };
    if (this.mutationInFlight) return false;
    this.mutationInFlight = true;
    this.update({ mutation: "saving", pending, message: "", expanded: true });
    try {
      const response = await fetchAdminJson<PkoLedger>(this.url(), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: pending.revision, event: pending.event }),
      }, { retries: 0 });
      this.loaded = true;
      this.update({ ledger: response, mutation: "idle", pending: null, message: "", quickKoVictimEntryId: null });
      this.changed?.();
      return true;
    } catch (error) {
      const fresh = await this.readCanonical();
      if (fresh?.events.some(item => item.eventId === pending.event.eventId)) {
        this.update({ ledger: fresh, mutation: "idle", pending: null, message: "Операция подтверждена журналом.", quickKoVictimEntryId: null });
        this.changed?.();
        return true;
      }
      const status = (error as Error & { status?: number }).status;
      if (status === 409) {
        this.update({ ...(fresh ? { ledger: fresh } : {}), mutation: "conflict", pending: null,
          message: `${(error as Error).message}. Журнал обновлён; сверьте состояние и подтвердите новое действие.` });
      } else {
        this.update({ ...(fresh ? { ledger: fresh } : {}), mutation: "uncertain", pending,
          message: `${(error as Error).message}. Результат не подтверждён: Другие KO не изменены; действия заблокированы; повтор отправит то же событие.` });
      }
      return false;
    } finally { this.mutationInFlight = false; }
  }
  private mutationInFlight = false;
  private async readCanonical() {
    try { const ledger = await fetchAdminJson<PkoLedger>(this.url(), undefined, { retries: 0 }); this.loaded = true; return ledger; }
    catch { return null; }
  }
  retryUncertain() { const pending = this.state.pending; return pending ? this.append(pending.event, true) : Promise.resolve(false); }
  clearConflict() { if (this.state.mutation === "conflict") this.update({ mutation: "idle", message: "" }); }
}

const controllers = new Map<string, PkoLedgerController>();
export function resetPkoLedgerControllersForTests() { controllers.clear(); }
export function getPkoLedgerController(id: string) {
  let controller = controllers.get(id);
  if (!controller) { controller = new PkoLedgerController(id); controllers.set(id, controller); }
  return controller;
}
export function usePkoLedgerController(id: string, locked = false, onChanged?: () => void, enabled = true) {
  const controller = getPkoLedgerController(id);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => { controller.configure(locked || !enabled, onChanged); if (enabled) controller.ensureLoaded(); }, [controller, locked, onChanged, enabled]);
  return { controller, state };
}
