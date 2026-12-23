"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackButton } from "@/components/ui/back-button";
import { getTelegramInitData } from "@/lib/telegram";
import { resolveCurrentPlayer } from "@/lib/current-player";
import { ADVENT_2026_DAYS, ADVENT_2026_GIFT_TYPES, DEFAULT_ADVENT_2026_CONFIG, type Advent2026Config, type Advent2026Day, type Advent2026DayNumber, type Advent2026Gift, type Advent2026GiftType } from "@/config/advent-2026";
import { ADVENT_2026_CAMPAIGN_BUDGET_CAP, ADVENT_2026_DAILY_BUDGET_CAP, ADVENT_2026_PRESET_CATALOG } from "@/config/advent-2026-preset";
import type { Player } from "@/types/domain";

type ClaimRow = { id: string; playerId: string; playerName: string; day: number; rewardSnapshot: Record<string, unknown>; rewardGranted: boolean; redemptionCode: string | null; status: string; estimatedCost: number; usedAt: string | null; openedAt: string };
type AuditRow = { action: string; actorId: string; createdAt: string; afterState: Advent2026Config };
type OpenCount = { day: number; count: number };
type CostRow = { day: number; status: string; giftType: string; count: number; estimatedCost: number };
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
      setLoaded(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить кампанию");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const currentDay = useMemo(() => config.days.find((item) => item.day === selected) ?? config.days[0], [config.days, selected]);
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
    const accepted = window.confirm(`Применить подготовленный календарь на 22–30 декабря и включить кампанию?\n\nМаксимальный расчётный бюджет: ${ADVENT_2026_CAMPAIGN_BUDGET_CAP} ₽ (оценочные, пока не подтверждённые владельцем цены). Турнирные бонусы останутся выключенными. Уже опубликованные дни и все claims сохранятся.`);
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
      setNotice("Подготовленная кампания применена. Опубликованные дни и ранее выданные подарки сохранены; двери откроются по московскому расписанию.");
      setLoaded(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Не удалось применить подготовленную кампанию"); }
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
            <p className="mt-1 text-sm leading-6 text-white/65">Все девять дверей, описания и локальные изображения подготовлены. Подарок разыгрывается сервером один раз на игрока в день; повторное открытие возвращает тот же claim. При исчерпании лимитов автоматически выдаётся бесплатный цифровой сюрприз.</p>
          </div>
          <button type="button" disabled={!loaded || saving} onClick={() => void applyPreset()} className="min-h-11 rounded-xl bg-[#d8bd70] px-4 py-2 text-sm font-semibold text-[#11170f] disabled:opacity-40">Утвердить и применить готовую кампанию</button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs font-semibold text-[#e1cc84]">Предел расходов</p><p className="mt-1 text-sm">до {ADVENT_2026_DAILY_BUDGET_CAP} ₽ в день</p><p className="mt-1 text-[11px] leading-5 text-white/50">8 дней подарков • максимум {ADVENT_2026_CAMPAIGN_BUDGET_CAP} ₽. Это расчётная себестоимость, не подтверждённые цены клуба. Перед нажатием владелец утверждает эти пределы.</p></div>
          <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs font-semibold text-[#e1cc84]">Турнирные бонусы</p><p className="mt-1 text-sm">Сохранены выключенными</p><p className="mt-1 text-[11px] leading-5 text-white/50">Расписание подтверждено, но стартовые стеки, re-entry и add-on правила отсутствуют. ID и условия бонусов не привязаны; кампания не меняет турниры, рейтинг или Ledger.</p></div>
          <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs font-semibold text-[#e1cc84]">Публикации и история</p><p className="mt-1 text-sm">Сохраняются существующие</p><p className="mt-1 text-[11px] leading-5 text-white/50">Одно подтверждённое действие включает подготовленную кампанию. Уже опубликованные двери не заменяются; открытые двери и выданные коды остаются неизменными. Изменение попадёт в аудит.</p></div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ADVENT_2026_PRESET_CATALOG.map((item) => <article key={item.type} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[.08] bg-black/20 p-3">
            <Image src={item.imageUrl} alt="" width={56} height={56} unoptimized className="h-14 w-14 shrink-0 rounded-lg object-contain" />
            <div className="min-w-0"><p className="text-xs font-semibold">{item.title}</p><p className="mt-1 line-clamp-3 text-[10px] leading-4 text-white/55">{item.conditions}</p><p className="mt-1 text-[9px] uppercase tracking-wider text-white/35">{item.weight > 0 ? `вес ${item.weight}` : "выключено / только после согласования"}</p></div>
          </article>)}
        </div>
        <div className="mt-4 rounded-xl border border-white/[.08] bg-black/20 p-3">
          <h3 className="text-xs font-semibold text-[#e1cc84]">Подтверждённое расписание клуба</h3>
          <div className="mt-2 grid gap-x-4 gap-y-1 text-[10px] text-white/55 sm:grid-cols-2 lg:grid-cols-3">
            <p>23 · 19:00 · CLASSIC · <code>63639482-f75a-4686-8d3d-d2edaf073ca6</code></p>
            <p>24 · 19:00 · CRAZY PINEAPPLE · <code>e3aaa515-8fad-4cf8-8df6-3594ef878746</code></p>
            <p>25 · 19:00 · CHRISTMAS BOSS BOUNTY · <code>d8b74b99-99b3-4b35-9b74-18ae7e4793cb</code></p>
            <p>26 · 18:00 · RERAISE MAIN EVENT · <code>dea56456-e898-4d8e-9cfe-3abed72448f3</code></p>
            <p>27 · 17:00 · WIN THE BUTTON · <code>4580fb07-685c-4289-89fb-a13ba0b96b0b</code></p>
            <p>28–30 · отдельных турниров в опубликованном расписании нет</p>
          </div>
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
              <label className="block text-xs text-white/65">Дневной бюджет, ₽ (пусто — без лимита)<input type="number" min="0" value={currentDay.dailyBudget ?? ""} onChange={(event) => updateDay({ dailyBudget: event.target.value === "" ? null : Number(event.target.value) })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white" /></label>
              <div className="space-y-3"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Доступные подарки</h3><button type="button" onClick={addGift} className="rounded-lg border border-[#d6bc70]/35 px-3 py-2 text-xs text-[#e1cc84]">Добавить подарок</button></div>
                {!currentDay.gifts.length ? <p className="rounded-xl border border-dashed border-white/10 p-3 text-xs text-white/50">Пока подарков нет. Турнирные бонусы сохраняются выключенными до отдельного согласования условий.</p> : null}
                {currentDay.gifts.map((gift) => <div key={gift.id} className="space-y-2 rounded-xl border border-white/10 bg-black/20 p-3">
                  <div className="flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={gift.active} onChange={(e) => updateGift(gift.id, { active: e.target.checked })} />Активен</label><button type="button" className="text-xs text-red-200" onClick={() => updateDay({ gifts: currentDay.gifts.filter((item) => item.id !== gift.id) })}>Удалить</button></div>
                  <select value={gift.type} onChange={(e) => updateGift(gift.id, { type: e.target.value as Advent2026GiftType, title: giftLabels[e.target.value as Advent2026GiftType], active: ["free_entry", "free_reentry", "free_addon", "stack_5000", "stack_10000"].includes(e.target.value) ? false : gift.active, maxDiscount: e.target.value.startsWith("bar_discount_") ? (gift.maxDiscount ?? 0) : null })} className="min-h-10 w-full rounded-lg border border-white/10 bg-[#101713] px-2 text-sm">{ADVENT_2026_GIFT_TYPES.map((type) => <option key={type} value={type}>{giftLabels[type]}</option>)}</select>
                  <div className="grid grid-cols-2 gap-2"><input value={gift.title} maxLength={120} placeholder="Название" onChange={(e) => updateGift(gift.id, { title: e.target.value })} className="min-h-10 min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /><input value={gift.imageUrl} placeholder="/путь-к-изображению" onChange={(e) => updateGift(gift.id, { imageUrl: e.target.value })} className="min-h-10 min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></div>
                  <textarea value={gift.description} maxLength={1200} placeholder="Условия использования" onChange={(e) => updateGift(gift.id, { description: e.target.value })} className="min-h-16 w-full rounded-lg border border-white/10 bg-black/30 p-2 text-xs" />
                  <div className="grid grid-cols-2 gap-2"><label className="text-[10px] text-white/55">Вес<input type="number" min="0" max="100000" value={gift.weight} onChange={(e) => updateGift(gift.id, { weight: Number(e.target.value) })} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></label><label className="text-[10px] text-white/55">Макс. выдач<input type="number" min="1" value={gift.maxIssues ?? ""} placeholder="без лимита" onChange={(e) => updateGift(gift.id, { maxIssues: e.target.value ? Number(e.target.value) : null })} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></label><label className="text-[10px] text-white/55">Оценочная себестоимость<input type="number" min="0" value={gift.estimatedCost} onChange={(e) => updateGift(gift.id, { estimatedCost: Number(e.target.value) })} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></label><label className="text-[10px] text-white/55">Макс. сумма скидки<input type="number" min="0" value={gift.maxDiscount ?? ""} disabled={!gift.type.startsWith("bar_discount_")} placeholder="только для скидки" onChange={(e) => updateGift(gift.id, { maxDiscount: Number(e.target.value) })} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-xs disabled:opacity-40" /></label><label className="text-[10px] text-white/55">Срок, дней<input type="number" min="1" max="365" value={gift.validDays} onChange={(e) => updateGift(gift.id, { validDays: Number(e.target.value) })} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></label><label className="text-[10px] text-white/55">Код мероприятия<input value={gift.eventCode} onChange={(e) => updateGift(gift.id, { eventCode: e.target.value })} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-xs" /></label></div>
                </div>)}
              </div>
            </>}
          </fieldset>
          {currentDay.day !== 22 && currentDay.published && !currentDay.gifts.some((gift) => gift.active && gift.weight > 0) ? <p className="mt-3 rounded-xl border border-amber-300/20 bg-amber-950/20 p-3 text-xs text-amber-100">Если активные подарки закончатся или выйдет бюджет, игрок всё равно получит бесплатный цифровой сюрприз.</p> : null}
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
            <h2 className="font-semibold">Экономика кампании · оценки</h2><p className="mt-1 text-xs text-white/50">Это оценка заданной себестоимости, не данные финансового учёта.</p>
            <div className="mt-3 space-y-2">{ADVENT_2026_DAYS.filter((day) => day >= 23).map((day) => {
              const rows = costs.filter((row) => row.day === day);
              const issued = rows.reduce((sum, row) => sum + row.count, 0);
              const used = rows.filter((row) => row.status === "used").reduce((sum, row) => sum + row.count, 0);
              const issuedCost = rows.reduce((sum, row) => sum + row.estimatedCost, 0);
              const usedCost = rows.filter((row) => row.status === "used").reduce((sum, row) => sum + row.estimatedCost, 0);
              const dayConfig = config.days.find((item) => item.day === day)!;
              const budget = dayConfig.dailyBudget;
              return <div key={day} className="rounded-xl border border-white/[.07] bg-black/20 px-3 py-2 text-xs"><div className="flex justify-between"><span>День {day} · {issued} выдано · {used} использовано</span><span>{issuedCost} ₽ выдано</span></div><p className="mt-1 text-white/45">Использовано оценочно: {usedCost} ₽ · {budget === null ? "бюджет без лимита" : `бюджет ${budget} ₽, остаток ${Math.max(0, budget - issuedCost)} ₽`}</p>{dayConfig.gifts.filter((gift) => gift.maxIssues !== null).map((gift) => { const count = claims.filter((claim) => claim.day === day && claim.rewardSnapshot.giftId === gift.id).length; return <p key={gift.id} className="mt-1 text-white/45">{gift.title}: лимит {gift.maxIssues}, осталось {Math.max(0, gift.maxIssues! - count)}</p>; })}</div>;
            })}</div>
          </section>
          <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
            <h2 className="font-semibold">Выдачи и открытия</h2><p className="mt-1 text-xs text-white/50">Показаны последние {claims.length} записей.</p>
            <div className="mt-3 max-h-80 space-y-2 overflow-auto">{claims.length ? claims.map((claim) => <div key={`${claim.playerId}-${claim.day}`} className="rounded-xl border border-white/[.07] bg-black/20 px-3 py-2 text-xs"><div className="flex justify-between gap-2"><span className="truncate">{claim.playerName}</span><span>День {claim.day}</span></div><p className="mt-1 text-white/45">{claim.status === "used" ? "Использован" : claim.status === "expired" ? "Истёк" : claim.rewardGranted ? "Выдан, доступен" : "Открыт без трофея"} · {claim.redemptionCode ?? "Итоги года 2026"} · {new Date(claim.openedAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}</p></div>) : <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-white/45">Пока нет открытых дверей.</p>}</div>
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
