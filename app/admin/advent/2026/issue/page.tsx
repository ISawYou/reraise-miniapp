"use client";

import { useState } from "react";
import { getTelegramInitData } from "@/lib/telegram";

type Claim = { id: string; playerId: string; playerName: string; day: number; rewardSnapshot: Record<string, unknown>; redemptionCode: string | null; status: string; usedAt: string | null; clockSyncStatus?: string; clockSyncError?: string | null; clockSyncedAt?: string | null; redemptionAvailability?: { available: boolean; reason: string | null } | null };

function tournamentDate(snapshot: Record<string, unknown>) {
  return typeof snapshot.tournamentStartAt === "string"
    ? new Date(snapshot.tournamentStartAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " МСК"
    : null;
}

async function call(method: string, url: string, body?: unknown) {
  const initData = await getTelegramInitData();
  const response = await fetch(url, { method, credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json", ...(initData ? { "x-telegram-init-data": initData } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Запрос не выполнен");
  return data;
}

function clockStatus(claim: Claim) {
  if (claim.clockSyncStatus === "synced") return `Подарок выдан. Учёт в Poker Clock подтверждён${claim.clockSyncedAt ? ` · ${new Date(claim.clockSyncedAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}` : ""}`;
  if (claim.clockSyncStatus === "pending") return "Ожидает подтверждения Poker Clock";
  if (claim.clockSyncStatus === "failed") {
    const messages: Record<string, string> = { not_configured: "интеграция временно недоступна", timeout: "Poker Clock не ответил вовремя", network_error: "нет связи с Poker Clock", unauthorized: "не удалось пройти авторизацию", tournament_not_linked: "турнир не связан с Poker Clock", claim_conflict: "идентификатор бонуса уже занят другими данными", invalid_response: "получен некорректный ответ", tournament_not_bound: "турнир не указан в подарке", upstream_error: "Poker Clock временно недоступен", rejected: "запрос отклонён" };
    return `Подарок выдан. Не удалось обновить Poker Clock: ${messages[claim.clockSyncError ?? ""] ?? "не удалось подтвердить учёт"}`;
  }
  if (claim.clockSyncStatus === "not_required") return "Нужно согласовать учёт Poker Clock для старой выдачи";
  return "Не требуется";
}

export default function AdventGiftIssuePage() {
  const [query, setQuery] = useState("");
  const [claims, setClaims] = useState<Claim[]>([]);
  const [busy, setBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [claimErrors, setClaimErrors] = useState<Record<string, string>>({});
  const search = async () => {
    setBusy(true); setSearchError(""); setClaimErrors({});
    try { setClaims((await call("GET", `/api/admin/advent/2026/issue?q=${encodeURIComponent(query)}`)).claims ?? []); }
    catch (e) { setSearchError(e instanceof Error ? e.message : "Не удалось найти подарок"); }
    finally { setBusy(false); }
  };
  const redeem = async (claim: Claim, alreadyApplied = false) => {
    setBusy(true); setClaimErrors((current) => { const next = { ...current }; delete next[claim.id]; return next; });
    try { await call("POST", "/api/admin/advent/2026/issue", { claimId: claim.id, tournamentId: claim.rewardSnapshot.tournamentId ?? claim.rewardSnapshot.eventCode ?? null, ...(alreadyApplied ? { alreadyApplied: true } : {}) }); await search(); }
    catch (e) { setClaimErrors((current) => ({ ...current, [claim.id]: e instanceof Error ? e.message : "Не удалось подтвердить выдачу" })); }
    finally { setBusy(false); }
  };
  const retryClockSync = async (claim: Claim) => {
    setBusy(true); setClaimErrors((current) => { const next = { ...current }; delete next[claim.id]; return next; });
    try { await call("POST", "/api/admin/advent/2026/issue", { claimId: claim.id, retryClockSync: true }); await search(); }
    catch (e) { setClaimErrors((current) => ({ ...current, [claim.id]: e instanceof Error ? e.message : "Не удалось повторить синхронизацию" })); }
    finally { setBusy(false); }
  };
  const reconcileLegacyClockSync = async (claim: Claim, mode: "apply" | "already_accounted") => {
    const confirmation = mode === "apply"
      ? "Poker Clock добавит бонус к общему количеству фишек и среднему стеку. Физическая выдача повторно не выполняется. Продолжить?"
      : "Подтверждаете, что эти фишки уже были учтены вручную? В Poker Clock будет записано 0 дополнительных фишек. Продолжить?";
    if (!window.confirm(confirmation)) return;
    setBusy(true); setClaimErrors((current) => { const next = { ...current }; delete next[claim.id]; return next; });
    try { await call("POST", "/api/admin/advent/2026/issue", { claimId: claim.id, prepareClockSyncMode: mode }); await search(); }
    catch (e) { setClaimErrors((current) => ({ ...current, [claim.id]: e instanceof Error ? e.message : "Не удалось согласовать учёт Poker Clock" })); }
    finally { setBusy(false); }
  };
  return <main className="min-h-screen bg-[#07120d] px-4 pb-10 pt-[calc(1.5rem+env(safe-area-inset-top))] text-white"><div className="mx-auto max-w-2xl">
    <a href="/admin/advent/2026" className="text-sm text-[#ddc67c]">← Кампания</a>
    <p className="mt-5 text-[10px] tracking-[.28em] text-[#cbb46f]">АДВЕНТ РЕРЕЙЗ · 2026</p><h1 className="mt-2 text-2xl font-semibold">Выдача подарков</h1>
    <p className="mt-2 text-sm text-white/60">Найди игрока по нику или укажи уникальный код подарка. Подтверждение фиксируется в журнале.</p>
    <form className="mt-5 flex gap-2" onSubmit={(event) => { event.preventDefault(); void search(); }}><input value={query} onChange={(e) => setQuery(e.target.value)} className="min-h-12 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-3" placeholder="Ник игрока или код" /><button disabled={busy || !query.trim()} className="rounded-xl bg-[#d8bd70] px-4 font-semibold text-[#11170f] disabled:opacity-50">Найти</button></form>
    {searchError ? <p role="alert" className="mt-4 rounded-xl border border-red-300/25 bg-red-950/30 p-3 text-sm">{searchError}</p> : null}
    <div className="mt-4 space-y-3">{claims.map((claim) => {
      const stackBonus = claim.rewardSnapshot.giftType === "stack_5000" || claim.rewardSnapshot.giftType === "stack_10000";
      const stackAmount = claim.rewardSnapshot.giftType === "stack_5000" ? 5000 : claim.rewardSnapshot.giftType === "stack_10000" ? 10000 : null;
      const tournamentGift = typeof claim.rewardSnapshot.tournamentId === "string";
      const available = claim.status === "available" && claim.redemptionAvailability?.available !== false;
      const validity = tournamentGift
        ? `Действует только на турнире «${String(claim.rewardSnapshot.tournamentTitle ?? "указанный турнир") }»${tournamentDate(claim.rewardSnapshot) ? ` · ${tournamentDate(claim.rewardSnapshot)}` : ""}`
        : typeof claim.rewardSnapshot.validUntil === "string"
          ? `Действует до ${new Date(claim.rewardSnapshot.validUntil).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}`
          : "Срок действия не указан";
      return <article key={claim.id} data-testid={`advent-claim-${claim.id}`} className="rounded-2xl border border-white/10 bg-white/[.04] p-4"><div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">{claim.playerName} · день {claim.day}</h2><span className="text-xs text-white/55">{claim.status === "used" ? "Фактическая выдача подтверждена" : claim.redemptionAvailability?.available === false ? "Недоступен" : claim.status === "expired" ? "Истёк" : "Доступен"}</span></div><p className="mt-2 text-sm text-[#e2cf91]">{String(claim.rewardSnapshot.title ?? "Подарок")}</p>{stackAmount ? <p className="mt-1 text-sm font-medium text-white">Бонус к стеку: +{stackAmount.toLocaleString("ru-RU")} фишек</p> : null}<p className="mt-1 text-xs text-white/50">Код: {claim.redemptionCode ?? "не предусмотрен"} · {validity}</p>{tournamentGift ? <p className="mt-1 text-xs leading-5 text-[#e2cf91]">Турнир ID: <code>{String(claim.rewardSnapshot.tournamentId)}</code></p> : null}{claim.redemptionAvailability?.available === false && claim.redemptionAvailability.reason ? <p role="status" className="mt-3 rounded-xl border border-amber-300/25 bg-amber-950/25 p-3 text-sm text-[#ead58a]">{claim.redemptionAvailability.reason}</p> : null}{claimErrors[claim.id] ? <p role="alert" className="mt-3 rounded-xl border border-red-300/25 bg-red-950/30 p-3 text-sm">{claimErrors[claim.id]}</p> : null}{stackBonus && claim.status === "used" ? <p className={`mt-2 text-sm ${claim.clockSyncStatus === "failed" ? "text-red-300" : "text-white/70"}`}>{clockStatus(claim)}</p> : null}{claim.usedAt ? <p className="mt-2 text-xs text-white/45">Подтверждён: {new Date(claim.usedAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}</p> : null}{available ? <button disabled={busy || !claim.redemptionCode} onClick={() => void redeem(claim)} className="mt-3 min-h-11 rounded-xl border border-[#d8bd70]/45 px-4 text-sm text-[#ead58a] disabled:opacity-40">Подтвердить фактическую выдачу</button> : null}{stackBonus && available ? <button disabled={busy || !claim.redemptionCode} onClick={() => { if (window.confirm("Подтверждаете, что этот бонус к стеку уже физически выдан игроку? Poker Clock зафиксирует его без повторного добавления фишек.")) void redeem(claim, true); }} className="mt-2 block min-h-11 rounded-xl border border-white/20 px-4 text-sm text-white/75 disabled:opacity-40">Подтвердить уже выданный бонус</button> : null}{stackBonus && claim.status === "used" && (claim.clockSyncStatus === "pending" || claim.clockSyncStatus === "failed") ? <button disabled={busy} onClick={() => void retryClockSync(claim)} className="mt-2 block min-h-11 rounded-xl border border-sky-300/30 px-4 text-sm text-sky-200 disabled:opacity-40">Повторить только синхронизацию Poker Clock</button> : null}{stackBonus && claim.status === "used" && (!claim.clockSyncStatus || claim.clockSyncStatus === "not_required") ? <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs leading-5 text-white/60">Старая выдача без статуса Poker Clock. Выбери только способ учёта; физически выдавать подарок повторно не нужно.</p><button disabled={busy} onClick={() => void reconcileLegacyClockSync(claim, "apply")} className="mt-3 block min-h-11 rounded-xl border border-sky-300/30 px-4 text-sm text-sky-200 disabled:opacity-40">Добавить бонус в Poker Clock</button><button disabled={busy} onClick={() => void reconcileLegacyClockSync(claim, "already_accounted")} className="mt-2 block min-h-11 rounded-xl border border-white/20 px-4 text-sm text-white/75 disabled:opacity-40">Бонус уже учтён вручную</button></div> : null}</article>;
    })}</div>
    {claims.length === 0 ? <p className="mt-5 rounded-xl border border-dashed border-white/10 p-4 text-sm text-white/50">Результаты появятся после поиска.</p> : null}
  </div></main>;
}
