"use client";

import { useCallback, useEffect, useState } from "react";
import { createFloorControlUuid } from "@/lib/floor-control-uuid";

type Grant = { grantId: string; actorId: string; capability: string; tableId: string | null; expiresAt: string };
export function ShadowStaffGrantPanel({ sessionId, revision, tables }: { sessionId: string; revision: number; tables: Array<{ id: string; tableNumber: number }> }) {
  const [targetActorId, setTargetActorId] = useState("");
  const [capability, setCapability] = useState("front_desk");
  const [tableId, setTableId] = useState("");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [message, setMessage] = useState("");
  const fetchGrants = useCallback(async () => { const r = await fetch(`/api/admin/floor-control/shadow/staff-grants/${sessionId}`, { cache: "no-store" }); const d = await r.json(); if (!r.ok) throw new Error(d.error); return d.grants as Grant[]; }, [sessionId]);
  const load = async () => { setGrants(await fetchGrants()); };
  useEffect(() => { let active = true; void fetchGrants().then(value => { if (active) setGrants(value); }).catch(e => { if (active) setMessage(e.message); }); return () => { active = false; }; }, [fetchGrants]);
  async function grant() {
    const key = createFloorControlUuid();
    const id = createFloorControlUuid();
    const r = await fetch("/api/admin/floor-control/shadow/staff-grants", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ sessionId, expectedRevision: revision, targetActorId, capability, tableId: capability === "dealer_view" ? tableId : null, grantId: id, expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString() }) });
    const data = await r.json();
    if (!r.ok) { setMessage(data.error || "Не удалось выдать доступ"); return; }
    setMessage("Доступ выдан на 8 часов и записан в журнал Shadow-сессии."); setTargetActorId(""); await load(); window.location.reload();
  }
  async function revoke(grant: Grant) {
    if (!window.confirm("Отозвать синтетический доступ сотрудника?")) return;
    const r = await fetch(`/api/admin/floor-control/shadow/staff-grants/${sessionId}/${grant.grantId}`, { method: "DELETE", headers: { "content-type": "application/json", "idempotency-key": createFloorControlUuid() }, body: JSON.stringify({ expectedRevision: revision }) });
    const data = await r.json();
    if (!r.ok) { setMessage(data.error || "Не удалось отозвать доступ"); return; }
    setMessage("Доступ отозван."); await load(); window.location.reload();
  }
  return <details className="rounded-xl border border-white/10 bg-zinc-900 p-3"><summary className="cursor-pointer font-semibold">Временный доступ сотрудников · только Shadow</summary><p className="mt-2 text-xs text-zinc-400">Front Desk/Pit Boss — существующие operator аккаунты. Dealer — активная карточка дилера и один выбранный стол. Срок 8 часов; доступ не относится к реальным турнирам.</p><div className="mt-3 grid gap-2 sm:grid-cols-4"><label className="text-xs">Player ID<input value={targetActorId} onChange={e => setTargetActorId(e.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2" placeholder="UUID сотрудника"/></label><label className="text-xs">Роль<select value={capability} onChange={e => setCapability(e.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2"><option value="front_desk">Front Desk</option><option value="pit_boss">Pit Boss</option><option value="dealer_view">Dealer · просмотр стола</option></select></label>{capability === "dealer_view" && <label className="text-xs">Стол<select value={tableId} onChange={e => setTableId(e.target.value)} className="mt-1 min-h-10 w-full rounded bg-zinc-800 p-2">{tables.map(table => <option key={table.id} value={table.id}>Стол {table.tableNumber}</option>)}</select></label>}<button disabled={!targetActorId || (capability === "dealer_view" && !tableId)} onClick={() => void grant()} className="mt-4 min-h-10 rounded bg-amber-500 px-3 font-semibold text-black disabled:opacity-40">Выдать на 8 часов</button></div>{message && <p role="status" className="mt-2 text-sm">{message}</p>}<ul className="mt-3 space-y-2">{grants.map(grant => <li key={grant.grantId} className="flex flex-wrap items-center justify-between gap-2 rounded bg-zinc-950 p-2 text-xs"><span>{grant.actorId} · {grant.capability}{grant.tableId ? ` · стол ${tables.find(t => t.id === grant.tableId)?.tableNumber ?? "?"}` : " · вся сессия"} · до {new Date(grant.expiresAt).toLocaleTimeString("ru-RU")}</span><button onClick={() => void revoke(grant)} className="min-h-8 rounded border border-red-500/40 px-2 text-red-200">Отозвать</button></li>)}</ul></details>;
}
