"use client";

import { useCallback, useEffect, useState } from "react";
import { BackButton } from "@/components/ui/back-button";
import { resolveCurrentPlayer } from "@/lib/current-player";
import { isSuperAdmin } from "@/lib/roles";
import type { Player } from "@/types/domain";

type StaffPayout = {
  playerId: string; name: string; role: "dealer" | "administrator"; shiftCount: number;
  paidHours: number; accruedRub: number; taxiRub: number; payoutRub: number;
  shifts: { id: string; startedAt: string; endedAt: string; tournamentId: string | null; paidHours: number | null; accruedRub: number; taxiRub: number; payoutRub: number }[];
};
type Result = {
  range: { from: string; to: string }; convention: string; staff: StaffPayout[];
  subtotals: { dealerRub: number; administratorRub: number; grandTotalRub: number };
  attention: { id: string; name: string; role: "dealer" | "administrator"; startedAt: string; endedAt: string | null; reason: "open" | "missing_payout_data" }[];
};

function rub(value: number) { return `${value.toLocaleString("ru-RU")} ₽`; }
function dateTime(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}
function shiftDate(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export default function WeeklyStaffPayoutPage() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    resolveCurrentPlayer().then((current) => setPlayer(current)).catch(() => setPlayer(null)).finally(() => setAccessChecked(true));
  }, []);

  const load = useCallback(async (nextRange?: { from: string; to: string }) => {
    setLoading(true); setError(""); setCopied(false);
    try {
      const query = nextRange ? `?from=${encodeURIComponent(nextRange.from)}&to=${encodeURIComponent(nextRange.to)}` : "";
      const response = await fetch(`/api/admin/payroll/weekly${query}`, { cache: "no-store", credentials: "include" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Не удалось загрузить сводку");
      setResult(payload as Result); setRange(payload.range);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить сводку");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { if (accessChecked && isSuperAdmin(player?.role)) void load(); }, [accessChecked, player, load]);

  if (!accessChecked) return <main className="min-h-screen bg-black px-4 py-6 text-white"><p>Проверяем доступ...</p></main>;
  if (!isSuperAdmin(player?.role)) return <main className="min-h-screen bg-black px-4 py-6 text-white"><div className="mx-auto max-w-3xl"><BackButton href="/admin" className="mb-4" /><section className="rounded-xl border border-white/10 bg-white/5 p-4"><h1 className="text-xl font-semibold">Доступ запрещён</h1><p className="mt-2 text-sm text-white/70">Сводка доступна только супер-администратору.</p></section></div></main>;

  const changeWeek = (delta: number) => range && void load({ from: shiftDate(range.from, 7 * delta), to: shiftDate(range.to, 7 * delta) });
  const copyList = async () => {
    if (!result) return;
    const text = result.staff.map((item) => `${item.name} — ${item.role === "dealer" ? "дилер" : "администратор"}: ${rub(item.payoutRub)}`).join("\n");
    try { await navigator.clipboard.writeText(text || "Нет завершённых смен за период"); setCopied(true); }
    catch { setError("Не удалось скопировать список. Проверьте разрешение браузера на буфер обмена."); }
  };

  return <main className="min-h-screen bg-black px-4 py-6 pb-16 text-white"><div className="mx-auto max-w-3xl">
    <BackButton href="/admin" className="mb-4" />
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">Выплаты за неделю</h1><p className="mt-1 text-sm text-white/60">Сводка начислений по завершённым сменам</p></div><button type="button" onClick={copyList} disabled={!result || loading} className="rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40">{copied ? "Список скопирован" : "Скопировать список выплат"}</button></div>
    <section className="mt-5 rounded-xl border border-white/10 bg-white/[0.04] p-4">
      <div className="flex flex-wrap items-end gap-3"><label className="grid gap-1 text-xs text-white/60">С даты<input aria-label="С даты" type="date" value={range?.from ?? ""} onChange={(e) => setRange((r) => ({ from: e.target.value, to: r?.to ?? e.target.value }))} className="rounded-lg border border-white/15 bg-black px-3 py-2 text-sm text-white" /></label><label className="grid gap-1 text-xs text-white/60">По дату<input aria-label="По дату" type="date" value={range?.to ?? ""} onChange={(e) => setRange((r) => ({ from: r?.from ?? e.target.value, to: e.target.value }))} className="rounded-lg border border-white/15 bg-black px-3 py-2 text-sm text-white" /></label><button type="button" onClick={() => range && void load(range)} disabled={!range || loading} className="rounded-lg bg-yellow-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">Показать</button><button type="button" onClick={() => changeWeek(-1)} disabled={!range || loading} className="rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-50">← Неделя</button><button type="button" onClick={() => changeWeek(1)} disabled={!range || loading} className="rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-50">Неделя →</button></div>
      {result ? <p className="mt-3 text-xs text-white/50">Период: {result.range.from} — {result.range.to}. {result.convention}</p> : null}
    </section>
    {error ? <p role="alert" className="mt-4 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p> : null}
    {loading ? <p className="mt-5 text-sm text-white/60">Загружаем смены...</p> : result ? <>
      <p className="mt-4 rounded-lg bg-white/[0.04] p-3 text-xs text-white/60">Это расчёт начислений по сохранённым суммам смен. Он не подтверждает фактическую оплату и не создаёт платёж.</p>
      <section className="mt-4 grid gap-3 sm:grid-cols-3">{[["Дилеры", result.subtotals.dealerRub], ["Администраторы", result.subtotals.administratorRub], ["Всего", result.subtotals.grandTotalRub]].map(([label, amount]) => <div key={String(label)} className="rounded-xl border border-white/10 bg-white/[0.04] p-4"><p className="text-xs text-white/55">{label}</p><p className="mt-1 text-xl font-semibold">{rub(Number(amount))}</p></div>)}</section>
      <h2 className="mb-2 mt-6 text-lg font-semibold">Сотрудники</h2>
      {result.staff.length ? <div className="space-y-3">{result.staff.map((person) => <details key={`${person.role}:${person.playerId}`} className="rounded-xl border border-white/10 bg-white/[0.04] p-4"><summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2"><span><span className="font-medium">{person.name}</span><span className="ml-2 text-xs text-white/50">{person.role === "dealer" ? "дилер" : "администратор"} · {person.shiftCount} смен{person.role === "dealer" ? ` · ${person.paidHours} ч` : ""}</span></span><strong>{rub(person.payoutRub)}</strong></summary><div className="mt-3 border-t border-white/10 pt-2 text-sm"><div className="flex justify-between py-1 text-white/70"><span>Начислено по сменам</span><span>{rub(person.accruedRub)}</span></div>{person.role === "dealer" ? <div className="flex justify-between py-1 text-white/70"><span>Такси</span><span>{rub(person.taxiRub)}</span></div> : null}{person.shifts.map((shift) => <div key={shift.id} className="mt-2 rounded-lg bg-black/30 p-3"><div className="flex flex-wrap justify-between gap-1"><span>{dateTime(shift.startedAt)} — {dateTime(shift.endedAt)}</span><strong>{rub(shift.payoutRub)}</strong></div><p className="mt-1 text-xs text-white/50">{shift.tournamentId ? "Смена с турниром" : "Без турнира"}{shift.paidHours == null ? "" : ` · ${shift.paidHours} ч · начислено ${rub(shift.accruedRub)}`}{shift.taxiRub ? ` · такси ${rub(shift.taxiRub)}` : ""}</p></div>)}</div></details>)}</div> : <p className="rounded-xl border border-white/10 p-4 text-sm text-white/55">За период нет завершённых смен.</p>}
      <section className="mt-7"><h2 className="text-lg font-semibold">Открытые и требующие проверки смены</h2><p className="mt-1 text-xs text-white/50">Они не включены в итог.</p>{result.attention.length ? <div className="mt-3 space-y-2">{result.attention.map((shift) => <div key={`${shift.role}:${shift.id}`} className="flex flex-wrap justify-between gap-2 rounded-lg border border-amber-300/20 bg-amber-400/[0.06] p-3 text-sm"><span>{shift.name} · {shift.role === "dealer" ? "дилер" : "администратор"} · {dateTime(shift.startedAt)}</span><span className="text-amber-200">{shift.reason === "open" ? "Открыта" : "Нет сохранённых данных выплаты"}</span></div>)}</div> : <p className="mt-2 text-sm text-white/50">Таких смен нет.</p>}</section>
    </> : null}
  </div></main>;
}
