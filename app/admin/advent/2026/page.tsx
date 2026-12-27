"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackButton } from "@/components/ui/back-button";
import { getTelegramInitData } from "@/lib/telegram";
import { resolveCurrentPlayer } from "@/lib/current-player";
import { ADVENT_2026_DAYS, ADVENT_2026_GIFT_TYPES, DEFAULT_ADVENT_2026_CONFIG, isAdventTournamentGiftCompatible, isAdventTournamentGiftType, type Advent2026Config, type Advent2026Day, type Advent2026DayNumber, type Advent2026Gift, type Advent2026GiftType } from "@/config/advent-2026";
import { isTournamentScheduledForAdventDoor, withOwnerApprovedAdventTerms, type AdventScheduledTournament } from "@/features/advent-2026-tournament-binding";
import { ADVENT_2026_PRESET_CATALOG } from "@/config/advent-2026-preset";
import type { Player } from "@/types/domain";

type ClaimRow = { id: string; playerId: string; playerName: string; day: number; rewardSnapshot: Record<string, unknown>; rewardGranted: boolean; redemptionCode: string | null; status: string; estimatedCost: number; usedAt: string | null; openedAt: string };
type AuditRow = { action: string; actorId: string; createdAt: string; afterState: Advent2026Config };
type OpenCount = { day: number; count: number };
type CostRow = { day: number; status: string; giftType: string; count: number; estimatedCost: number };
type GiftCount = { issued: number; used: number; available: number };
type AnnualCollectibleReplacementPreview = { total: number; replaceable: number; preservedUsed: number; other: number };
const giftLabels: Record<Advent2026GiftType, string> = { free_tea: "Бесплатный чай", free_coffee: "Бесплатный кофе", free_soft_drink: "Безалкогольный напиток", bar_discount_10: "Скидка 10% на бар", bar_discount_20: "Скидка 20% на бар", bar_discount_30: "Скидка 30% на бар", free_entry: "Бесплатный первоначальный вход", free_reentry: "Бесплатный re-entry", free_addon: "Бесплатный add-on", stack_5000: "+5 000 фишек к стеку", stack_10000: "+10 000 фишек к стеку", digital_surprise: "Цифровой праздничный сюрприз" };

async function adminRequest(method = "GET", body?: unknown) {
  const initData = await getTelegramInitData();
  const response = await fetch("/api/admin/advent/2026", {
    method,
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(initData ? { "x-telegram-init-data": initData } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Не удалось выполнить запрос");
  return data;
}

export default function AdminAdvent2026Page() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [config, setConfig] = useState<Advent2026Config>(DEFAULT_ADVENT_2026_CONFIG);
  const [selected, setSelected] = useState<Advent2026DayNumber>(22);
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [opensByDay, setOpensByDay] = useState<OpenCount[]>([]);
  const [costs, setCosts] = useState<CostRow[]>([]);
  const [giftCounts, setGiftCounts] = useState<Record<string, GiftCount>>({});
  const [annualReplacement, setAnnualReplacement] = useState<AnnualCollectibleReplacementPreview>({ total: 0, replaceable: 0, preservedUsed: 0, other: 0 });
  const [eligibleTournaments, setEligibleTournaments] = useState<AdventScheduledTournament[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [previewDate, setPreviewDate] = useState("2026-12-23T12:00");

  const load = useCallback(async () => {
    setLoading(true); setError(""); setLoaded(false);
    try {
      const current = await resolveCurrentPlayer();
      setPlayer(current);
      if (current.role !== "admin") throw new Error("Управление календарём доступно администратору клуба");
      const data = await adminRequest();
      setConfig(data.config);
      setClaims(data.claims ?? []);
      setAudit(data.audit ?? []);
      setOpensByDay(data.opensByDay ?? []);
      setCosts(data.costs ?? []);
      setGiftCounts(data.giftCounts ?? {});
      setAnnualReplacement(data.annualCollectibleReplacement ?? { total: 0, replaceable: 0, preservedUsed: 0, other: 0 });
      setEligibleTournaments(data.eligibleTournaments ?? []);
      setLoaded(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить кампанию");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const currentDay = useMemo(() => config.days.find((item) => item.day === selected) ?? config.days[0], [config.days, selected]);
  const getGiftTargets = useCallback((gift: Advent2026Gift, dayNumber = currentDay.day) => {
    if (!isAdventTournamentGiftType(gift.type)) return [];
    return eligibleTournaments.filter((rawTarget) => {
      if (!isTournamentScheduledForAdventDoor(dayNumber, rawTarget.startAt)) return false;
      const target = withOwnerApprovedAdventTerms(dayNumber, rawTarget);
      const startAt = new Date(target.startAt ?? "").getTime();
      return isAdventTournamentGiftCompatible(gift.type, target) && startAt > Date.now();
    });
  }, [currentDay.day, eligibleTournaments]);
  const drawPool = useMemo(() => currentDay.gifts.filter((gift) => gift.active && gift.weight > 0 && gift.type !== "digital_surprise" && (!isAdventTournamentGiftType(gift.type) || getGiftTargets(gift).some((target) => target.id === gift.eventCode))), [currentDay.gifts, getGiftTargets]);
  const totalDrawWeight = drawPool.reduce((sum, gift) => sum + gift.weight, 0);
  const displayDayTitle = currentDay.day === 22 ? "Итоги года 2026" : currentDay.title;
  const displayDayDescription = currentDay.day === 22 ? "Персональные итоги года: турниры, достижения и яркие моменты в РЕРЕЙЗ." : currentDay.description;
  const updateDay = (patch: Partial<Advent2026Day>) => setConfig((old) => ({ ...old, days: old.days.map((item) => item.day === selected ? { ...item, ...patch } : item) }));
  const save = async (action: "save" | "publish" | "unpublish" | "enable" | "disable" | "publish_ready_days") => {
    if (!loaded || saving) return;
    setSaving(true); setError(""); setNotice("");
    const next = { ...config, ...(action === "enable" ? { enabled: true } : action === "disable" ? { enabled: false } : {}), days: config.days.map((item) => action === "publish_ready_days" && item.title.trim() && (item.day === 22 || item.gifts.some((gift) => gift.active && gift.weight > 0)) ? { ...item, published: true } : item.day === selected ? { ...item, ...(action === "publish" ? { published: true } : action === "unpublish" ? { published: false } : {}) } : item) };
    try {
      const data = await adminRequest("PUT", { config: next, action: action === "enable" ? "enable" : action === "disable" ? "disable" : action });
      setConfig(data.config);
      const overview = await adminRequest();
      setClaims(overview.claims ?? []);
      setAudit(overview.audit ?? []);
      setOpensByDay(overview.opensByDay ?? []);
      setCosts(overview.costs ?? []);
      setGiftCounts(overview.giftCounts ?? {});
      setEligibleTournaments(overview.eligibleTournaments ?? []);
      setNotice(action === "publish" ? `Дверь ${selected} опубликована` : action === "unpublish" ? `Дверь ${selected} снята с публикации` : action === "enable" ? "Календарь включён" : action === "disable" ? "Календарь выключен" : action === "publish_ready_days" ? "Заполненные дни поставлены в расписание; двери откроются автоматически по московскому времени" : "Черновик сохранён");
      setLoaded(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Не удалось сохранить кампанию"); }
    finally { setSaving(false); }
  };
  const updateGift = (id: string, patch: Partial<Advent2026Gift>) => updateDay({ gifts: currentDay.gifts.map((gift) => gift.id === id ? { ...gift, ...patch } : gift) });
  const addGift = () => {
    const type: Advent2026GiftType = "free_tea";
    const gift: Advent2026Gift = { id: `gift_${crypto.randomUUID().slice(0, 8)}`, type, title: giftLabels[type], description: "", imageUrl: "", active: false, weight: 0, maxIssues: null, estimatedCost: 0, maxDiscount: null, validDays: 30, eventCode: "" };
    updateDay({ gifts: [...currentDay.gifts, gift] });
  };
  const applyPreset = async () => {
    if (!loaded || saving) return;
    const accepted = window.confirm("Применить подарочную кампанию 23–30 декабря и включить календарь? Настройки подарочных дверей обновятся для будущих выдач; уже созданные подарки и их статусы останутся неизменными. День 22 с итогами года сохраняется. Турнирные бонусы попадут в розыгрыш только при привязке к реальному открытому совместимому турниру.");
    if (!accepted) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const data = await adminRequest("PUT", { action: "apply_preset" });
      setConfig(data.config);
      const overview = await adminRequest();
      setClaims(overview.claims ?? []);
      setAudit(overview.audit ?? []);
      setOpensByDay(overview.opensByDay ?? []);
      setCosts(overview.costs ?? []);
      setGiftCounts(overview.giftCounts ?? {});
      setEligibleTournaments(overview.eligibleTournaments ?? []);
      setNotice("Подготовленная кампания применена. Опубликованные дни и ранее выданные подарки сохранены; двери откроются по московскому расписанию.");
      setLoaded(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Не удалось применить подготовленную кампанию"); }
    finally { setSaving(false); }
  };
  const refreshTournamentBindings = async () => {
    if (!loaded || saving) return;
    if (!window.confirm("Обновить привязки турнирных подарков для будущих выдач по фактическому расписанию клуба? Уже выданные подарки, их коды, статусы, публикации дверей и claims останутся без изменений.")) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const data = await adminRequest("PUT", { action: "refresh_tournament_bindings" });
      const overview = await adminRequest();
      setConfig(data.config);
      setClaims(overview.claims ?? []);
      setAudit(overview.audit ?? []);
      setOpensByDay(overview.opensByDay ?? []);
      setCosts(overview.costs ?? []);
      setGiftCounts(overview.giftCounts ?? {});
      setEligibleTournaments(overview.eligibleTournaments ?? []);
      setNotice("Привязки турнирных подарков обновлены по реальному расписанию. Ранее выданные подарки и их коды сохранены.");
      setLoaded(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Не удалось обновить привязки турниров"); }
    finally { setSaving(false); }
  };
  const replaceDecember28Claims = async () => {
    if (!loaded || saving || annualReplacement.replaceable < 1) return;
    const expectedCount = annualReplacement.replaceable;
    if (!window.confirm(`Заменить ${expectedCount} неиспользованных подарка двери 28 декабря на медаль «РЕРЕЙЗ 2026»? Их коды будут отключены, исходные розыгрыши останутся в аудите. Уже использованные подарки (${annualReplacement.preservedUsed}) сохраняются.`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const data = await adminRequest("PUT", { action: "replace_december_28_collectible_claims", expectedCount });
      setAnnualReplacement(data.annualCollectibleReplacement ?? { total: 0, replaceable: 0, preservedUsed: 0, other: 0 });
      setNotice(`Заменено подарков: ${data.replacement?.replaced ?? 0}. Сохранено уже использованных: ${data.replacement?.preservedUsed ?? 0}.`);
      const overview = await adminRequest();
      setClaims(overview.claims ?? []);
      setAudit(overview.audit ?? []);
      setOpensByDay(overview.opensByDay ?? []);
      setCosts(overview.costs ?? []);
      setGiftCounts(overview.giftCounts ?? {});
      setEligibleTournaments(overview.eligibleTournaments ?? []);
      setAnnualReplacement(overview.annualCollectibleReplacement ?? { total: 0, replaceable: 0, preservedUsed: 0, other: 0 });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Не удалось заменить подарки 28 декабря"); }
    finally { setSaving(false); }
  };

  if (loading) return <main className="min-h-screen bg-[#080b09] px-4 pt-12 text-white"><p>Загружаем настройки адвента…</p></main>;
  if (!player || player.role !== "admin") return <main className="min-h-screen bg-[#080b09] px-4 pt-12 text-white"><div className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-white/5 p-5"><h1 className="text-xl font-semibold">Нет доступа</h1><p className="mt-2 text-sm text-white/65">{error || "Управление календарём доступно администратору клуба."}</p><button className="mt-4 underline" onClick={() => void load()}>Повторить</button></div></main>;

  return <main className="min-h-screen bg-[#080b09] px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] text-white">
    <div className="mx-auto max-w-5xl">
      <BackButton />
      <header className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-[10px] tracking-[.28em] text-[#cbb46f]">УПРАВЛЕНИЕ КАМПАНИЕЙ</p><h1 className="mt-2 text-2xl font-semibold">Адвент РЕРЕЙЗ · 2026</h1><p className="mt-1 text-sm text-white/55">22–30 декабря • Europe/Moscow</p></div>
        <div className="flex flex-wrap gap-2"><Link href="/admin/advent/2026/issue" className="rounded-xl border border-[#d6bc70]/35 px-4 py-2 text-sm text-[#e1cc84]">Выдача подарков →</Link><Link href="/advent/2026" className="rounded-xl border border-[#d6bc70]/35 px-4 py-2 text-sm text-[#e1cc84]">Открыть preview →</Link></div>
      </header>
      {error ? <div role="alert" className="mt-4 rounded-xl border border-red-300/25 bg-red-950/25 p-3 text-sm text-red-100">{error}<button className="ml-3 underline" onClick={() => void load()}>Повторить</button></div> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl border border-emerald-300/20 bg-emerald-950/25 p-3 text-sm text-emerald-100">{notice}</p> : null}

      <section className="mt-5 rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Публичная кампания</h2><p className="mt-1 text-xs text-white/55">После включения опубликованные двери откроются автоматически в 00:00 по Москве в свой день.</p></div>
          <span className={`rounded-full border px-3 py-1 text-xs ${config.enabled ? "border-emerald-300/30 text-emerald-200" : "border-white/15 text-white/55"}`}>{config.enabled ? "Включена" : "Выключена"}</span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button disabled={!loaded || saving || config.enabled} onClick={() => void save("enable")} className="rounded-xl bg-[#d8bd70] px-4 py-2 text-sm font-semibold text-[#11170f] disabled:opacity-40">Включить кампанию</button>
          <button disabled={!loaded || saving || !config.enabled} onClick={() => void save("disable")} className="rounded-xl border border-white/15 px-4 py-2 text-sm disabled:opacity-40">Выключить кампанию</button>
          <button disabled={!loaded || saving || !config.days.some((day) => !day.published && day.title.trim() && (day.day === 22 || day.gifts.some((gift) => gift.active && gift.weight > 0)))} onClick={() => void save("publish_ready_days")} className="rounded-xl border border-[#d6bc70]/35 px-4 py-2 text-sm text-[#e1cc84] disabled:opacity-40">Опубликовать подготовленные дни по расписанию</button>
        </div>
      </section>

      {annualReplacement.total > 0 ? <section className="mt-4 rounded-2xl border border-[#d6bc70]/25 bg-[#d6bc70]/[.05] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Дверь 28 декабря · РЕРЕЙЗ 2026</h2>
            <p className="mt-1 text-sm text-white/60">Всего открыто: {annualReplacement.total} · ожидают замены: {annualReplacement.replaceable} · использованы и сохраняются: {annualReplacement.preservedUsed}</p>
            <p className="mt-1 text-xs text-white/45">Замена отключает только неиспользованные коды за московские сутки 28 декабря и сохраняет исходный розыгрыш в журнале аудита.</p>
          </div>
          {annualReplacement.replaceable > 0 ? <button type="button" disabled={!loaded || saving} onClick={() => void replaceDecember28Claims()} className="min-h-11 rounded-xl bg-[#d8bd70] px-4 py-2 text-sm font-semibold text-[#11170f] disabled:opacity-40">Заменить неиспользованные подарки</button> : <span className="rounded-full border border-emerald-300/25 px-3 py-1 text-xs text-emerald-200">Сверка завершена</span>}
        </div>
      </section> : null}

      <section className="mt-4 rounded-2xl border border-[#d6bc70]/30 bg-[radial-gradient(ellipse_at_top_right,rgba(207,185,105,.12),transparent_55%),linear-gradient(115deg,#10251a,#08130d)] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="text-[10px] tracking-[.24em] text-[#d8c47e]">ГОТОВАЯ КОНФИГУРАЦИЯ · 22–30 ДЕКАБРЯ</p>
            <h2 className="mt-2 text-lg font-semibold">Календарь заполнен заранее</h2>
            <p className="mt-1 text-sm leading-6 text-white/65">Двери 23–30 доступны автоматически по московскому времени. При открытии сервер случайно выбирает один реальный подарок; повторный запрос возвращает тот же результат. Для каждой двери сохраняется ровно один claim на игрока.</p>
          </div>
          {!config.enabled ? <button type="button" disabled={!loaded || saving} onClick={() => void applyPreset()} className="min-h-11 rounded-xl bg-[#d8bd70] px-4 py-2 text-sm font-semibold text-[#11170f] disabled:opacity-40">Утвердить и применить готовую кампанию</button> : <button type="button" disabled={!loaded || saving} onClick={() => void refreshTournamentBindings()} className="min-h-11 rounded-xl bg-[#d8bd70] px-4 py-2 text-sm font-semibold text-[#11170f] disabled:opacity-40">Обновить привязки турнирных подарков</button>}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs font-semibold text-[#e1cc84]">Случайный выбор</p><p className="mt-1 text-sm">Исходные веса — 100</p><p className="mt-1 text-[11px] leading-5 text-white/50">Недоступные турнирные бонусы исключаются до розыгрыша. Остальные активные веса автоматически нормализуются.</p></div>
          <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs font-semibold text-[#e1cc84]">Реальные турниры</p><p className="mt-1 text-sm">Будущих открытых турниров: {eligibleTournaments.length}</p><p className="mt-1 text-[11px] leading-5 text-white/50">Подарки связываются с событием того же московского дня. Подтверждённые владельцем условия add-on и re-entry действуют только для Advent и не меняют правила турниров.</p></div>
          <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs font-semibold text-[#e1cc84]">История и изменения</p><p className="mt-1 text-sm">Claims неизменны</p><p className="mt-1 text-[11px] leading-5 text-white/50">Настройки применяются к будущим выдачам. Уже созданные подарки и статусы погашения сохраняются; изменение конфигурации записывается в аудит.</p></div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ADVENT_2026_PRESET_CATALOG.map((item) => <article key={item.type} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[.08] bg-black/20 p-3">
            <Image src={item.imageUrl} alt="" width={56} height={56} unoptimized className="h-14 w-14 shrink-0 rounded-lg object-contain" />
            <div className="min-w-0"><p className="text-xs font-semibold">{item.title}</p><p className="mt-1 line-clamp-3 text-[10px] leading-4 text-white/55">{item.conditions}</p><p className="mt-1 text-[9px] uppercase tracking-wider text-white/50">Вес {item.weight}{item.tournamentOnly ? " · нужен совместимый турнир" : " · клубный подарок"}</p><p className="mt-1 text-[9px] text-white/35">{giftCounts[item.type]?.issued ?? 0} выдано · {giftCounts[item.type]?.used ?? 0} использовано · {giftCounts[item.type]?.available ?? 0} доступно</p></div>
          </article>)}
        </div>
        <div className="mt-4 rounded-xl border border-white/[.08] bg-black/20 p-3">
          <h3 className="text-xs font-semibold text-[#e1cc84]">Расписание дверей и фактические веса</h3>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {config.days.filter((day) => day.day >= 23).map((day) => {
              const eligible = day.gifts.filter((gift) => gift.active && gift.weight > 0 && gift.type !== "digital_surprise" && (!isAdventTournamentGiftType(gift.type) || getGiftTargets(gift, day.day).some((target) => target.id === gift.eventCode)));
              const total = eligible.reduce((sum, gift) => sum + gift.weight, 0);
              const targetRows = eligible.flatMap((gift) => isAdventTournamentGiftType(gift.type) ? getGiftTargets(gift, day.day).filter((target) => target.id === gift.eventCode) : []);
              const uniqueTargets = Array.from(new Map(targetRows.map((target) => [target.id, target])).values());
              const counts = costs.filter((row) => row.day === day.day);
              const issued = counts.reduce((sum, row) => sum + row.count, 0);
              const used = counts.filter((row) => row.status === "used").reduce((sum, row) => sum + row.count, 0);
              return <article key={day.day} className="rounded-lg border border-white/[.07] p-3 text-[10px] leading-5">
                <p className="font-semibold text-white">{day.day} декабря · {uniqueTargets.length ? uniqueTargets.map((target) => `${target.title} · ${new Date(target.startAt ?? "").toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} МСК`).join("; ") : "турнира нет — обычные подарки"}</p>
                <p className="mt-1 text-white/55">{issued} выдано · {used} использовано · {issued - used} не использовано</p>
                <p className="mt-1 text-white/70">{eligible.length ? eligible.map((gift) => `${gift.title}: ${(gift.weight / total * 100).toFixed(1)}%`).join(" · ") : "Нет доступного подарка; обновите привязки и проверьте активные веса."}</p>
              </article>;
            })}
          </div>
        </div>
        <div className="mt-4 rounded-xl border border-white/[.08] bg-black/20 p-3">
          <h3 className="text-xs font-semibold text-[#e1cc84]">Открытые турниры из базы клуба</h3>
          {eligibleTournaments.length ? <div className="mt-2 grid gap-x-4 gap-y-2 text-[10px] text-white/55 sm:grid-cols-2">{eligibleTournaments.map((tournament) => <p key={tournament.id}>{tournament.title} · {new Date(tournament.startAt ?? "").toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} · <code>{tournament.id}</code></p>)}</div> : <p className="mt-2 text-[10px] text-white/45">Сейчас нет открытых будущих турниров. Турнирные бонусы не попадут в розыгрыш, пока не появится совместимый турнир.</p>}
        </div>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(320px,.95fr)]">
        <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
          <h2 className="font-semibold">Дни календаря</h2>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {ADVENT_2026_DAYS.map((day) => {
              const value = config.days.find((item) => item.day === day)!;
              const openCount = opensByDay.find((item) => item.day === day)?.count ?? 0;
              return <button key={day} onClick={() => setSelected(day)} className={`min-h-12 rounded-xl border text-sm ${selected === day ? "border-[#d8bd70] bg-[#d8bd70]/10 text-[#e6d18b]" : "border-white/10 bg-black/20 text-white/75"}`}><span className="font-semibold">{day}</span><span className="ml-1 text-[10px]">{value.published ? "LIVE" : "draft"}</span><span className="block text-[9px] text-white/40">{openCount} открытий</span></button>;
            })}
          </div>
          <fieldset disabled={!loaded || saving} className="mt-5 space-y-3 disabled:opacity-60">
            <label className="block text-xs text-white/65">Название<input value={displayDayTitle} readOnly={currentDay.day === 22} maxLength={120} onChange={(event) => updateDay({ title: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white read-only:opacity-70" /></label>
            <label className="block text-xs text-white/65">Описание<input value={displayDayDescription} readOnly={currentDay.day === 22} maxLength={1200} onChange={(event) => updateDay({ description: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white read-only:opacity-70" /></label>
            {currentDay.day === 22 ? <p className="rounded-xl border border-[#d6bc70]/20 bg-black/20 p-3 text-sm text-white/70">22 декабря — переход в «Итоги года 2026». Случайные подарки и настройки календаря на этот день не применяются.</p> : <>
              <p className="rounded-xl border border-white/[.08] bg-black/20 p-3 text-xs text-white/55">Лимитов количества и бюджета нет. Вероятность считается по активным подаркам, применимым к этой двери. Один результат сохраняется навсегда для игрока и дня.</p>
              <div className="space-y-3"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Доступные подарки</h3><button type="button" onClick={addGift} className="rounded-lg border border-[#d6bc70]/35 px-3 py-2 text-xs text-[#e1cc84]">Добавить подарок</button></div>
                {!currentDay.gifts.length ? <p className="rounded-xl border border-dashed border-white/10 p-3 text-xs text-white/50">Для гарантированной выдачи нужен хотя бы один активный клубный подарок с положительным весом.</p> : null}
                {currentDay.gifts.map((gift) => <div key={gift.id} className="space-y-2 rounded-xl border border-white/10 bg-black/20 p-3">
                  <div className="flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={gift.active} disabled={isAdventTournamentGiftType(gift.type) && !gift.eventCode} onChange={(e) => updateGift(gift.id, { active: e.target.checked })} />Активен</label><button type="button" className="text-xs text-red-200" onClick={() => updateDay({ gifts: currentDay.gifts.filter((item) => item.id !== gift.id) })}>Удалить</button></div>
                  <select value={gift.type} onChange={(e) => { const type = e.target.value as Advent2026GiftType; updateGift(gift.id, { type, title: giftLabels[type], active: !isAdventTournamentGiftType(type) && type !== "digital_surprise", eventCode: "", maxIssues: null, maxDiscount: null }); }} className="min-h-10 w-full rounded-lg border border-white/10 bg-[#101713] px-2 text-sm">{ADVENT_2026_GIFT_TYPES.filter((type) => type !== "digital_surprise").map((type) => <option key={type} value={type}>{giftLabels[type]}</option>)}</select>
                  {isAdventTournamentGiftType(gift.type) ? <label className="block text-[10px] text-white/55">Точный открытый турнир (ID из базы клуба)<select value={gift.eventCode} onChange={(event) => updateGift(gift.id, { eventCode: event.target.value, active: Boolean(event.target.value) })} className="mt-1 min-h-10 w-full rounded-lg border border-white/10 bg-[#101713] px-2 text-xs"><option value="">Не привязан · исключён из розыгрыша</option>{getGiftTargets(gift).map((target) => <option key={target.id} value={target.id}>{target.title} · {new Date(target.startAt ?? "").toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} · {target.id}</option>)}</select></label> : null}
                  {isAdventTournamentGiftType(gift.type) && gift.active && gift.weight > 0 && !getGiftTargets(gift).length ? <p className="rounded-lg border border-amber-300/15 bg-amber-950/15 p-2 text-[10px] leading-4 text-amber-100/75">На эту дату нет будущего совместимого турнира. Подарок исключён из розыгрыша; привязка пересчитается по расписанию перед будущим открытием двери.</p> : null}
                  <div className="grid grid-cols-2 gap-2"><input value={gift.title} maxLength={120} placeholder="Название" onChange={(e) => updateGift(gift.id, { title: e.target.value })} className="min-h-10 min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /><input value={gift.imageUrl} placeholder="/путь-к-изображению" onChange={(e) => updateGift(gift.id, { imageUrl: e.target.value })} className="min-h-10 min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></div>
                  <textarea value={gift.description} maxLength={1200} placeholder="Условия использования" onChange={(e) => updateGift(gift.id, { description: e.target.value })} className="min-h-16 w-full rounded-lg border border-white/10 bg-black/30 p-2 text-xs" />
                  <div className="grid grid-cols-2 gap-2"><label className="text-[10px] text-white/55">Вес<input type="number" min="0" max="100000" value={gift.weight} onChange={(e) => updateGift(gift.id, { weight: Number(e.target.value) })} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></label><label className="text-[10px] text-white/55">Срок, дней<input type="number" min="1" max="365" value={gift.validDays} onChange={(e) => updateGift(gift.id, { validDays: Number(e.target.value) })} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></label></div>
                  <p className="text-[10px] text-[#e1cc84]">Вероятность для этой двери: {drawPool.some((item) => item.id === gift.id) && totalDrawWeight > 0 ? `${(gift.weight / totalDrawWeight * 100).toFixed(1)}%` : "не участвует"}</p>
                </div>)}
              </div>
            </>}
          </fieldset>
          {currentDay.day !== 22 && currentDay.published && drawPool.length === 0 ? <p className="mt-3 rounded-xl border border-amber-300/20 bg-amber-950/20 p-3 text-xs text-amber-100">Сохранение заблокировано: добавьте или включите хотя бы один клубный подарок. Дверь не будет опубликована без гарантированного подарка.</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button disabled={!loaded || saving} onClick={() => void save("save")} className="min-h-11 rounded-xl border border-white/15 px-4 text-sm disabled:opacity-40">Сохранить черновик</button>
            {currentDay.published ? <button disabled={!loaded || saving} onClick={() => void save("unpublish")} className="min-h-11 rounded-xl border border-white/15 px-4 text-sm disabled:opacity-40">Снять с публикации</button> : <button disabled={!loaded || saving || !currentDay.title.trim() || (currentDay.day !== 22 && !currentDay.gifts.some((gift) => gift.active && gift.weight > 0))} onClick={() => void save("publish")} className="min-h-11 rounded-xl bg-[#d8bd70] px-4 text-sm font-semibold text-[#11170f] disabled:opacity-40">Добавить день в расписание</button>}
          </div>
        </section>

        <div className="space-y-5">
          <section className="rounded-2xl border border-[#d4bf7b]/20 bg-[radial-gradient(ellipse_at_top_right,rgba(207,185,105,.1),transparent_55%),linear-gradient(115deg,#10251a,#08130d)] p-5">
            <p className="text-[10px] tracking-[.24em] text-[#d8c47e]">ПРЕДПРОСМОТР · ДВЕРЬ {currentDay.day}</p>
            <div className="mt-4 flex min-h-36 items-center justify-center rounded-2xl border border-[#d6bc70]/30 bg-black/20">
              {currentDay.imageUrl ? <Image src={currentDay.imageUrl} alt="" width={112} height={112} unoptimized className="max-h-28 max-w-[65%] object-contain" /> : <span aria-hidden="true" className="text-5xl text-[#d8bd70]">{currentDay.day}</span>}
            </div>
            <h3 className="mt-4 text-lg font-semibold">{displayDayTitle || "Название дня"}</h3>
            <p className="mt-1 text-sm text-white/65">{displayDayDescription || "Здесь будет описание подарка."}</p>
            <p className="mt-3 text-[10px] uppercase tracking-[.18em] text-white/40">{currentDay.published ? "Опубликовано" : "Черновик • игрокам не виден"}</p>
          </section>
          <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
            <h2 className="font-semibold">Локальная проверка даты</h2><p className="mt-1 text-xs leading-5 text-white/55">Тестовая дата работает только локально и в этом preview. Игроки не могут менять серверное время в production.</p>
            <label className="mt-3 block text-xs text-white/65">Дата и время<input type="datetime-local" value={previewDate} onChange={(event) => setPreviewDate(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white" /></label>
            <a href={`/advent/2026?previewAt=${encodeURIComponent(new Date(previewDate).toISOString())}`} className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-[#d6bc70]/35 px-4 text-sm text-[#e1cc84]">Открыть локальный preview</a>
          </section>
          <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
            <h2 className="font-semibold">Сводка по дверям</h2><p className="mt-1 text-xs text-white/50">Число выдач и подтверждённых применений; лимита выдач нет.</p>
            <div className="mt-3 space-y-2">{ADVENT_2026_DAYS.filter((day) => day >= 23).map((day) => {
              const rows = costs.filter((row) => row.day === day);
              const issued = rows.reduce((sum, row) => sum + row.count, 0);
              const used = rows.filter((row) => row.status === "used").reduce((sum, row) => sum + row.count, 0);
              const available = rows.filter((row) => row.status === "available").reduce((sum, row) => sum + row.count, 0);
              return <div key={day} className="rounded-xl border border-white/[.07] bg-black/20 px-3 py-2 text-xs">День {day} · {issued} выдано · {used} использовано · {available} доступно</div>;
            })}</div>
          </section>
          <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
            <h2 className="font-semibold">Выдачи и открытия</h2><p className="mt-1 text-xs text-white/50">Показаны последние {claims.length} записей.</p>
            <div className="mt-3 max-h-80 space-y-2 overflow-auto">{claims.length ? claims.map((claim) => <div key={`${claim.playerId}-${claim.day}`} className="rounded-xl border border-white/[.07] bg-black/20 px-3 py-2 text-xs"><div className="flex justify-between gap-2"><span className="truncate">{claim.playerName}</span><span>День {claim.day}</span></div><p className="mt-1 text-white/45">{claim.status === "used" ? "Использован" : claim.status === "expired" ? "Истёк" : claim.day === 22 ? "Итоги года открыты" : "Подарок выдан, ожидает применения"} · {claim.redemptionCode ?? "Итоги года 2026"} · {new Date(claim.openedAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}</p></div>) : <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-white/45">Пока нет открытых дверей.</p>}</div>
          </section>
          <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
            <h2 className="font-semibold">История изменений администратора</h2>
            <div className="mt-3 max-h-56 space-y-2 overflow-auto">{audit.length ? audit.map((entry, index) => <div key={`${entry.createdAt}-${index}`} className="rounded-xl border border-white/[.07] bg-black/20 px-3 py-2 text-xs"><p>{entry.action}</p><p className="mt-1 text-white/45">{new Date(entry.createdAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} · {entry.actorId}</p></div>) : <p className="text-sm text-white/45">Изменений пока нет.</p>}</div>
          </section>
        </div>
      </div>
    </div>
  </main>;
}
