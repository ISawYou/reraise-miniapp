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
                  <select value={gift.type} onChange={(e) => { const type = e.target.value as Advent2026GiftType; updateGift(gift.id, { type, title: giftLabels[type], active: !isAdventTournamentGiftType(type) &7��t����k�w��SPOSABLE_DATABASE !== "true" || !["localhost", "127.0.0.1"].includes(parsed.hostname) || parsed.pathname !== "/reraise") {
    throw new Error("Advent integration tests require the explicit disposable localhost PostgreSQL database");
  }
}
const h = vi.hoisted(() => ({ db: null as unknown as typeof Database }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get(_target, key) { const value = Reflect.get(h.db, key); return typeof value === "function" ? value.bind(h.db) : value; } }) }));
const { PostgresAdvent2026Repository, Advent2026DoorClosedError } = await import("../PostgresAdvent2026Repository");
const repo = new PostgresAdvent2026Repository();
const p1 = randomUUID(), p2 = randomUUID(), admin = randomUUID(), tournament = randomUUID();
let client: ReturnType<typeof postgres>;

function campaign(enabled = true): Advent2026Config {
  return {
    enabled,
    days: DEFAULT_ADVENT_2026_CONFIG.days.map((day) => day.day === 22
      ? { ...day, published: true, title: "Wrapped sample", description: "Personal story" }
      : day.day >= 23
      ? { ...day, published: true, title: day.day === 30 ? "RERAISE 2026" : "Клубный подарок", contentType: day.day === 30 ? "memorial_trophy" as const : "message" as const, gifts: [{ id: `gift_${day.day}`, type: "free_tea", title: "Чай клуба", description: "Предъявить сотруднику", imageUrl: "", active: true, weight: 1, maxIssues: null, estimatedCost: 100, maxDiscount: null, validDays: 30, eventCode: "" }] }
        : day),
  };
}

describe.runIf(!!url)("Advent 2026 durable claims on disposable PostgreSQL", () => {
  beforeAll(async () => {
    client = postgres(url!, { max: 12, onnotice: () => {} });
    h.db = drizzle(client, { schema });
    await h.db.insert(schema.players).values([{ id: p1, displayName: "Synthetic Advent 1" }, { id: p2, displayName: "Synthetic Advent 2" }, { id: admin, displayName: "Synthetic Admin", role: "admin" }]);
    await h.db.insert(schema.tournaments).values({ id: tournament, title: "Synthetic completed tournament", startAt: new Date("2026-06-10T16:00:00Z"), maxPlayers: 40, kind: "free", status: "completed", tournamentType: "classic" });
    await h.db.insert(schema.results).values({ tournamentId: tournament, playerId: p1, place: 1, ratingPoints: 10, arrived: true });
  });
  beforeEach(async () => {
    await h.db.delete(schema.advent2026AdminAudit);
    await h.db.delete(schema.advent2026Claims);
    await h.db.delete(schema.results).where(eq(schema.results.playerId, p2));
    await h.db.update(schema.tournaments).set({ status: "completed" }).where(eq(schema.tournaments.id, tournament));
    await h.db.delete(schema.appSettings).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await h.db.insert(schema.appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: campaign() });
  });
  afterAll(async () => {
    if (!client) return;
    await h.db.delete(schema.advent2026AdminAudit);
    await h.db.delete(schema.advent2026Claims);
    await h.db.delete(schema.tournaments).where(eq(schema.tournaments.id, tournament));
    await h.db.delete(schema.players).where(eq(schema.players.id, p1));
    await h.db.delete(schema.players).where(eq(schema.players.id, p2));
    await h.db.delete(schema.players).where(eq(schema.players.id, admin));
    await client.end({ timeout: 3 });
  });

  it("serializes concurrent claims into one durable gift receipt and repeated opens replay the original", async () => {
    const now = new Date("2026-12-21T21:05:00Z");
    const [left, right] = await Promise.all([repo.claim(p1, 22, now), repo.claim(p1, 22, now)]);
    expect(left.id).toBe(right.id);
    expect(left.rewardSnapshot).toMatchObject({ title: "Wrapped sample", targetUrl: "/wrapped/2026" });
    const updated = campaign();
    updated.days[0] = { ...updated.days[0], title: "Edited after opening" };
    await h.db.update(schema.appSettings).set({ value: updated }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const repeated = await repo.claim(p1, 22, new Date("2026-12-23T12:00:00Z"));
    expect(repeated.id).toBe(left.id);
    expect(repeated.rewardSnapshot).toMatchObject({ title: "Wrapped sample" });
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(1);
  });

  it("rejects future and expired doors and does not create claims", async () => {
    await expect(repo.claim(p1, 30, new Date("2026-12-23T12:00:00Z"))).rejects.toBeInstanceOf(Advent2026DoorClosedError);
    await expect(repo.claim(p1, 22, new Date("2026-12-31T21:00:00Z"))).rejects.toBeInstanceOf(Advent2026DoorClosedError);
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(0);
  });

  it("issues the memorial item only for a valid finalized 2026 result and stores an immutable separate award", async () => {
    const now = new Date("2026-12-29T21:05:00Z");
    const eligible = await repo.claim(p1, 30, now);
    const ineligible = await repo.claim(p2, 30, now);
    expect(eligible.rewardGranted).toBe(true);
    expect(eligible.rewardSnapshot).toMatchObject({ giftType: "free_tea", memorialAwardGranted: true, redemptionCode: expect.stringMatching(/^RR26-/) });
    expect(ineligible.rewardGranted).toBe(true);
    expect(ineligible.memorialAwardGranted).toBe(false);
    expect(await h.db.select().from(schema.results)).toHaveLength(1);
    expect((await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0].status).toBe("completed");
    expect(await repo.getGrantedMemorialAwards(p1)).toMatchObject([{ itemCode: "reraise-2026-memorial", title: "Памятная награда RERAISE 2026" }]);
  });

  it("matches Wrapped participation semantics and promotes the existing claim after canonical result correction", async () => {
    const now = new Date("2026-12-29T21:05:00Z");
    await h.db.insert(schema.results).values({ tournamentId: tournament, playerId: p2, place: 2, ratingPoints: 20, arrived: false });
    const initial = await repo.claim(p2, 30, now);
    expect(initial.rewardGranted).toBe(true);
    expect(initial.memorialAwardGranted).toBe(false);
    expect(await repo.getGrantedMemorialAwards(p2)).toEqual([]);

    // Wrapped accepts arrived=true or its legacy NULL + positive-points
    // fallback. A corrected false -> NULL result now makes this receipt eligible.
    await h.db.update(schema.results).set({ arrived: null }).where(eq(schema.results.playerId, p2));
    expect(await repo.getGrantedMemorialAwards(p2)).toMatchObject([{ itemCode: "reraise-2026-memorial" }]);
    const replay = await repo.claim(p2, 30, new Date("2026-12-30T12:00:00Z"));
    expect(replay.id).toBe(initial.id);
    expect(replay.rewardGranted).toBe(true);
    expect(replay.memorialAwardGranted).toBe(true);
    expect(await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.playerId, p2))).toHaveLength(1);
    expect(await repo.getGrantedMemorialAwards(p2)).toMatchObject([{ itemCode: "reraise-2026-memorial" }]);
  });

  it("promotes the same opened receipt when the tournament is finalized later", async () => {
    await h.db.insert(schema.results).values({ tournamentId: tournament, playerId: p2, place: 2, ratingPoints: 20, arrived: true });
    await h.db.update(schema.tournaments).set({ status: "open" }).where(eq(schema.tournaments.id, tournament));
    const pending = await repo.claim(p2, 30, new Date("2026-12-29T21:05:00Z"));
    expect(pending.rewardGranted).toBe(true);
    expect(pending.memorialAwardGranted).toBe(false);

    await h.db.update(schema.tournaments).set({ status: "completed" }).where(eq(schema.tournaments.id, tournament));
    const finalized = await repo.claim(p2, 30, new Date("2026-12-30T12:00:00Z"));
    expect(finalized.id).toBe(pending.id);
    expect(finalized.memorialAwardGranted).toBe(true);
    expect(await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.playerId, p2))).toHaveLength(1);
  });

  it("serializes physical gift caps and gives a digital fallback to the next player", async () => {
    const limited = campaign();
    const day = limited.days.find((item) => item.day === 23)!;
    day.dailyBudget = 100;
    day.gifts[0].maxIssues = 1;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const now = new Date("2026-12-22T21:05:00Z");
    const outcomes = await Promise.allSettled([repo.claim(p1, 23, now), repo.claim(p2, 23, now)]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(outcomes.filter((result) => result.status === "rejected")).toHaveLength(0);
    const rows = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.day, 23));
    const giftTypes = rows.map((row) => (row.rewardSnapshot as Record<string, unknown>).giftType);
    expect(rows).toHaveLength(2);
    expect(giftTypes.filter((type) => type === "free_tea")).toHaveLength(1);
    expect(giftTypes.filter((type) => type === "digital_surprise")).toHaveLength(1);
    expect(rows.reduce((sum, row) => sum + row.estimatedCost, 0)).toBe(100);
  });

  it("v2 always draws a real gift and filters an ineligible tournament bonus", async () => {
    const config = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    const day = config.days.find((item) => item.day === 23)!;
    const tea = day.gifts.find((gift) => gift.type === "free_tea")!;
    const stack = day.gifts.find((gift) => gift.type === "stack_5000")!;
    day.gifts = [
      { ...tea, active: true, weight: 8, maxIssues: null },
      { ...stack, active: true, weight: 40, eventCode: tournament },
    ];
    await h.db.update(schema.appSettings).set({ value: config }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));

    const now = new Date("2026-12-22T21:05:00Z");
    const [left, repeated] = await Promise.all([repo.claim(p1, 23, now), repo.claim(p1, 23, now)]);
    const right = await repo.claim(p2, 23, now);
    expect(repeated.id).toBe(left.id);
    expect(left.rewardSnapshot).toMatchObject({ giftType: "free_tea", granted: true, redemptionCode: expect.stringMatching(/^RR26-/) });
    expect(right.rewardSnapshot).toMatchObject({ giftType: "free_tea", granted: true, redemptionCode: expect.stringMatching(/^RR26-/) });
    const rows = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.day, 23));
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.playerId === p1)).toHaveLength(1);
    expect(rows.some((row) => (row.rewardSnapshot as Record<string, unknown>).giftType === "digital_surprise")).toBe(false);
    expect((await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0].status).toBe("completed");
  });

  it("binds a tournament gift by the same Moscow date and freezes its real target in the claim", async () => {
    const config = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    const day = config.days.find((item) => item.day === 23)!;
    day.gifts = day.gifts.map((gift) => ({ ...gift, active: gift.type === "free_reentry", weight: gift.type === "free_reentry" ? 2 : 0, eventCode: "" }));
    await h.db.update(schema.appSettings).set({ value: config }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await h.db.update(schema.tournaments).set({ status: "open", kind: "free", tournamentType: "classic", maxReEntries: null, reentryFeeRub: null, startAt: new Date("2026-12-23T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));
    const before = (await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0];

    const claim = await repo.claim(p1, 23, new Date("2026-12-23T10:00:00Z"));

    expect(claim.rewardSnapshot).toMatchObject({
      giftType: "free_reentry",
      tournamentId: tournament,
      tournamentTitle: "Synthetic completed tournament",
      tournamentStartAt: "2026-12-23T16:00:00.000Z",
      redemptionCode: expect.stringMatching(/^RR26-/),
    });
    expect((claim.rewardSnapshot as Record<string, unknown>).description).toContain("23 декабря 2026 г. в 19:00 МСК");
    expect((await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0]).toEqual(before);
  });

  it("does not bind a door to another date and keeps a guaranteed ordinary gift", async () => {
    const config = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    const day = config.days.find((item) => item.day === 23)!;
    day.gifts = day.gifts.map((gift) => ({ ...gift, active: gift.type === "free_tea" || gift.type === "stack_5000", weight: gift.type === "free_tea" ? 8 : gift.type === "stack_5000" ? 40 : 0, eventCode: "" }));
    await h.db.update(schema.appSettings).set({ value: config }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await h.db.update(schema.tournaments).set({ status: "open", kind: "free", tournamentType: "classic", startAt: new Date("2026-12-24T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));

    const claim = await repo.claim(p1, 23, new Date("2026-12-23T10:00:00Z"));

    expect(claim.rewardSnapshot).toMatchObject({ giftType: "free_tea", granted: true });
    expect((claim.rewardSnapshot as Record<string, unknown>).tournamentId).toBeUndefined();
  });

  it("keeps a door open with a zero-cost digital surprise when its gift budget is exhausted", async () => {
    const limited = campaign();
    limited.days.find((item) => item.day === 23)!.dailyBudget = 0;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const now = new Date("2026-12-22T21:05:00Z");
    const [first, repeated] = await Promise.all([repo.claim(p1, 23, now), repo.claim(p1, 23, now)]);
    expect(first.id).toBe(repeated.id);
    expect(first).toMatchObject({ rewardGranted: true, estimatedCost: 0, rewardSnapshot: { giftType: "digital_surprise", title: "Тёплый сюрприз RERAISE", imageUrl: "/advent/gifts/digital-surprise.svg" } });
    expect(first.redemptionCode).toBeNull();
    expect(await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.playerId, p1))).toHaveLength(1);
  });

  it("preserves the day 30 memorial eligibility when the physical-gift pool is exhausted", async () => {
    const limited = campaign();
    limited.days.find((item) => item.day === 30)!.dailyBudget = 0;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const claim = await repo.claim(p1, 30, new Date("2026-12-29T21:05:00Z"));
    expect(claim).toMatchObject({ rewardGranted: true, memorialAwardGranted: true, estimatedCost: 0, rewardSnapshot: { giftType: "digital_surprise", memorialAwardGranted: true } });
  });

  it("tracks expiry and atomically audits one staff redemption", async () => {
    const limited = campaign();
    limited.days.find((item) => item.day === 23)!.gifts[0].validDays = 1;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const claim = await repo.claim(p1, 23, new Date("2026-12-22T21:05:00Z"));
    await expect(repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-24T00:00:00Z"))).rejects.toThrow("Срок действия");
    const expired = (await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, claim.id)))[0];
    expect(expired.status).toBe("expired");

    const fresh = await repo.claim(p2, 23, new Date("2026-12-22T21:05:00Z"));
    const attempts = await Promise.allSettled([repo.redeemGiftClaim(fresh.id, admin, new Date("2026-12-23T12:00:00Z")), repo.redeemGiftClaim(fresh.id, admin, new Date("2026-12-23T12:00:00Z"))]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
    expect(attempts.find((attempt) => attempt.status === "fulfilled")?.status === "fulfilled" && attempts.find((attempt) => attempt.status === "fulfilled")?.value.status).toBe("used");
    const overview = await repo.getAdminOverview();
    expect(overview.audit.some((row) => row.action === "redeem_gift")).toBe(true);
  });

  it("redeems a tournament bonus only against its exact compatible tournament once", async () => {
    await h.db.update(schema.tournaments).set({ status: "open", kind: "paid", tournamentType: "classic", maxReEntries: 1, reentryFeeRub: 1500, startAt: new Date("2026-12-24T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));
    const [claim] = await h.db.insert(schema.advent2026Claims).values({
      playerId: p1,
      day: 23,
      rewardSnapshot: { day: 23, giftType: "free_reentry", tournamentId: tournament, eventCode: tournament, title: "Бесплатный re-entry", validUntil: "2027-01-21T00:00:00.000Z" },
      redemptionCode: "RR26-BOUND00001",
      openedAt: new Date("2026-12-23T09:00:00Z"),
    }).returning();
    const before = (await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0];
    await expect(repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-23T12:00:00Z"), p2)).rejects.toThrow("только для указанного турнира");
    const redeemed = await repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-23T12:00:00Z"), tournament);
    expect(redeemed.status).toBe("used");
    await expect(repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-23T12:01:00Z"), tournament)).rejects.toThrow("уже был использован");
    expect((await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0]).toEqual(before);
  });

  it("expires available gift snapshots when the player calendar is read", async () => {
    const limited = campaign();
    limited.days.find((item) => item.day === 23)!.gifts[0].validDays = 1;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await repo.claim(p1, 23, new Date("2026-12-22T21:05:00Z"));
    const claims = await repo.getClaims(p1, new Date("2026-12-24T00:00:00Z"));
    expect(claims.find((row) => row.day === 23)?.status).toBe("expired");
    expect((await h.db.select().from(schema.advent2026Claims)).every((row) => row.status === "expired")).toBe(true);
  });

  it("audits campaign edits transactionally without adding claims", async () => {
    const next = campaign(false);
    await repo.saveConfig(admin, next, "disable");
    expect(await repo.getConfig()).toEqual(next);
    const overview = await repo.getAdminOverview();
    expect(overview.audit).toHaveLength(1);
    expect(overview.audit[0]).toMatchObject({ actorId: admin, action: "disable", afterState: next });
    expect(overview.claims).toHaveLength(0);
    expect(overview.giftCounts).toEqual({});
    expect(overview.eligibleTournaments).toEqual([]);
  });

  it("applies the v2 preset while preserving Wrapped and every immutable claim snapshot", async () => {
    const before = structuredClone(DEFAULT_ADVENT_2026_CONFIG);
    before.days[0] = { ...before.days[0], published: true, title: "Already published Wrapped" };
    before.days[1] = { ...before.days[1], published: false, title: "Existing claimed door" };
    before.days[3] = { ...before.days[3], description: "Owner's saved draft" };
    await h.db.update(schema.appSettings).set({ value: before }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const [existingClaim] = await h.db.insert(schema.advent2026Claims).values({
      playerId: p1,
      day: 23,
      rewardSnapshot: { day: 23, giftType: "free_tea", title: "Already issued tea", validUntil: "2027-01-21T00:00:00.000Z" },
      redemptionCode: "RR26-IMMUTABLE1",
      openedAt: new Date("2026-12-22T21:05:00Z"),
    }).returning();

    const applied = await repo.applyPreset(admin);
    expect(applied.enabled).toBe(true);
    expect(applied.days.find((day) => day.day === 22)).toEqual(before.days[0]);
    expect(applied.distributionVersion).toBe(2);
    expect(applied.days.find((day) => day.day === 23)).toMatchObject({ published: true, title: "Праздничный подарок · 23 декабря", dailyBudget: null });
    expect(applied.days.find((day) => day.day === 24)).toMatchObject({ published: true, title: "Праздничный подарок · 24 декабря" });
    expect(applied.days.find((day) => day.day === 25)).toMatchObject({ published: true, title: "Праздничный подарок · 25 декабря" });
    const [claimAfter] = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, existingClaim.id));
    expect(claimAfter).toEqual(existingClaim);
    const audit = await h.db.select().from(schema.advent2026AdminAudit);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: admin, action: "apply_campaign_preset", afterState: applied });
  });

  it("refreshes only future tournament bindings and leaves every existing claim unchanged", async () => {
    const current = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    current.days[0] = { ...current.days[0], published: true, title: "The existing Wrapped title" };
    await h.db.update(schema.appSettings).set({ value: current }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await h.db.update(schema.tournaments).set({ status: "open", kind: "free", tournamentType: "classic", startAt: new Date("2026-12-23T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));
    const [existingClaim] = await h.db.insert(schema.advent2026Claims).values({ playerId: p1, day: 23, rewardSnapshot: { day: 23, giftType: "free_tea", title: "Already issued", redemptionCode: "RR26-KEEP000001" }, redemptionCode: "RR26-KEEP000001", openedAt: new Date("2026-12-23T09:00:00Z") }).returning();

    const refreshed = await repo.refreshTournamentBindings(admin, new Date("2026-12-23T10:00:00Z"));

    expect(refreshed).toMatchObject({ enabled: true, distributionVersion: 2, tournamentBindingVersion: 1 });
    expect(refreshed.days[0]).toEqual(current.days[0]);
    expect(refreshed.days.find((day) => day.day === 23)?.gifts.find((gift) => gift.type === "stack_5000")).toMatchObject({ active: true, eventCode: tournament });
    const [claimAfter] = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, existingClaim.id));
    expect(claimAfter).toEqual(existingClaim);
    const audit = await h.db.select().from(schema.advent2026AdminAudit);
    expect(audit.at(-1)).toMatchObject({ actorId: admin, action: "refresh_tournament_bindings", afterState: refreshed });
  });
});
