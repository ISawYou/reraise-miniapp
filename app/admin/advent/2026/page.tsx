"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackButton } from "@/components/ui/back-button";
import { getTelegramInitData } from "@/lib/telegram";
import { resolveCurrentPlayer } from "@/lib/current-player";
import { ADVENT_2026_DAYS, DEFAULT_ADVENT_2026_CONFIG, type Advent2026Config, type Advent2026Day, type Advent2026DayNumber } from "@/config/advent-2026";
import type { Player } from "@/types/domain";

type ClaimRow = { playerId: string; playerName: string; day: number; rewardSnapshot: Record<string, unknown>; rewardGranted: boolean; openedAt: string };
type AuditRow = { action: string; actorId: string; createdAt: string; afterState: Advent2026Config };
type OpenCount = { day: number; count: number };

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
  const [selected, setSelected] = useState<Advent2026DayNumber>(23);
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [opensByDay, setOpensByDay] = useState<OpenCount[]>([]);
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
      setLoaded(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить кампанию");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const currentDay = useMemo(() => config.days.find((item) => item.day === selected) ?? config.days[0], [config.days, selected]);
  const updateDay = (patch: Partial<Advent2026Day>) => setConfig((old) => ({ ...old, days: old.days.map((item) => item.day === selected ? { ...item, ...patch } : item) }));
  const save = async (action: "save" | "publish" | "unpublish" | "enable" | "disable") => {
    if (!loaded || saving) return;
    setSaving(true); setError(""); setNotice("");
    const next = { ...config, days: config.days.map((item) => item.day === selected ? { ...item, ...(action === "publish" ? { published: true } : action === "unpublish" ? { published: false } : {}) } : item) };
    try {
      const data = await adminRequest("PUT", { config: next, action: action === "enable" ? "enable" : action === "disable" ? "disable" : action });
      setConfig(data.config);
      const overview = await adminRequest();
      setClaims(overview.claims ?? []);
      setAudit(overview.audit ?? []);
      setOpensByDay(overview.opensByDay ?? []);
      setNotice(action === "publish" ? `Дверь ${selected} опубликована` : action === "unpublish" ? `Дверь ${selected} снята с публикации` : action === "enable" ? "Календарь включён" : action === "disable" ? "Календарь выключен" : "Черновик сохранён");
      setLoaded(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Не удалось сохранить кампанию"); }
    finally { setSaving(false); }
  };

  if (loading) return <main className="min-h-screen bg-[#080b09] px-4 pt-12 text-white"><p>Загружаем настройки адвента…</p></main>;
  if (!player || player.role !== "admin") return <main className="min-h-screen bg-[#080b09] px-4 pt-12 text-white"><div className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-white/5 p-5"><h1 className="text-xl font-semibold">Нет доступа</h1><p className="mt-2 text-sm text-white/65">{error || "Управление календарём доступно администратору клуба."}</p><button className="mt-4 underline" onClick={() => void load()}>Повторить</button></div></main>;

  return <main className="min-h-screen bg-[#080b09] px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] text-white">
    <div className="mx-auto max-w-5xl">
      <BackButton />
      <header className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-[10px] tracking-[.28em] text-[#cbb46f]">УПРАВЛЕНИЕ КАМПАНИЕЙ</p><h1 className="mt-2 text-2xl font-semibold">RERAISE ADVENT 2026</h1><p className="mt-1 text-sm text-white/55">23–30 декабря • Europe/Moscow</p></div>
        <Link href="/advent/2026" className="rounded-xl border border-[#d6bc70]/35 px-4 py-2 text-sm text-[#e1cc84]">Открыть player preview →</Link>
      </header>
      {error ? <div role="alert" className="mt-4 rounded-xl border border-red-300/25 bg-red-950/25 p-3 text-sm text-red-100">{error}<button className="ml-3 underline" onClick={() => void load()}>Повторить</button></div> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl border border-emerald-300/20 bg-emerald-950/25 p-3 text-sm text-emerald-100">{notice}</p> : null}

      <section className="mt-5 rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Публичная кампания</h2><p className="mt-1 text-xs text-white/55">Feature flag выключен до отдельного решения о запуске.</p></div>
          <span className={`rounded-full border px-3 py-1 text-xs ${config.enabled ? "border-emerald-300/30 text-emerald-200" : "border-white/15 text-white/55"}`}>{config.enabled ? "Включена" : "Выключена"}</span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button disabled={!loaded || saving || config.enabled} onClick={() => void save("enable")} className="rounded-xl bg-[#d8bd70] px-4 py-2 text-sm font-semibold text-[#11170f] disabled:opacity-40">Включить кампанию</button>
          <button disabled={!loaded || saving || !config.enabled} onClick={() => void save("disable")} className="rounded-xl border border-white/15 px-4 py-2 text-sm disabled:opacity-40">Выключить кампанию</button>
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
            <label className="block text-xs text-white/65">Название<input value={currentDay.title} maxLength={120} onChange={(event) => updateDay({ title: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white" /></label>
            <label className="block text-xs text-white/65">Описание<input value={currentDay.description} maxLength={1200} onChange={(event) => updateDay({ description: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white" /></label>
            <label className="block text-xs text-white/65">Тип контента<select value={currentDay.contentType} onChange={(event) => updateDay({ contentType: event.target.value as Advent2026Day["contentType"] })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-[#101713] px-3 text-sm text-white">{(currentDay.day === 23 ? [["wrapped", "Переход в Wrapped"]] : currentDay.day === 30 ? [["memorial_trophy", "Памятный трофей"]] : [["memorial_trophy", "Памятный трофей"], ["collectible", "Цифровой коллекционный предмет"], ["personal_card", "Персональная карточка"], ["announcement", "Клубное объявление"], ["message", "Праздничное сообщение"]]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="block text-xs text-white/65">Изображение<select value={currentDay.imageUrl} onChange={(event) => updateDay({ imageUrl: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-[#101713] px-3 text-sm text-white"><option value="">Без изображения</option><option value="/trophies/formats/classic.png">Медаль Classic</option><option value="/trophies/formats/bounty.png">Медаль Bounty</option><option value="/trophies/formats/phoenix.png">Медаль Phoenix</option><option value="/trophies/formats/deep-stack.png">Медаль Deep Stack</option><option value="/trophies/formats/boss-bounty.png">Медаль Boss Bounty</option><option value="/trophies/formats/win-the-button.png">Медаль Win the Button</option><option value="/trophies/formats/mystery-bounty.png">Медаль Mystery Bounty</option><option value="/trophies/formats/crazy-pineapple.png">Медаль Crazy Pineapple</option><option value="/trophies/formats/bomb-pot.png">Медаль Bomb Pot</option><option value="/trophies/formats/boost-rating.png">Медаль Main Event</option><option value="/trophies/formats/free-roll.png">Медаль Free Roll</option><option value="/trophies/formats/omaha-holdem-mix.png">Медаль Omaha / Holdem Mix</option><option value="/trophies/formats/progressive-knockout.png">Медаль Progressive Knockout</option></select></label>
            <label className="block text-xs text-white/65">Путь назначения, если нужен<input value={currentDay.targetUrl} placeholder="/wrapped/2026" onChange={(event) => updateDay({ targetUrl: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white" /></label>
            <label className="block text-xs text-white/65">Код цифрового предмета<input value={currentDay.itemCode} placeholder="Короткий постоянный код" onChange={(event) => updateDay({ itemCode: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white" /></label>
            <label className="block text-xs text-white/65">Текст подарка или карточки<textarea value={currentDay.message} maxLength={4000} rows={4} onChange={(event) => updateDay({ message: event.target.value })} className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white" /></label>
          </fieldset>
          {!currentDay.title.trim() ? <p className="mt-3 rounded-xl border border-amber-300/20 bg-amber-950/20 p-3 text-xs text-amber-100">День не будет показан игрокам, пока для него не задано название и владелец не опубликует содержимое.</p> : null}
          {currentDay.published && !currentDay.description.trim() && !currentDay.message.trim() && !currentDay.targetUrl.trim() ? <p className="mt-3 text-xs text-amber-100">Проверь: опубликованный день не содержит описания, сообщения или назначения.</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button disabled={!loaded || saving} onClick={() => void save("save")} className="min-h-11 rounded-xl border border-white/15 px-4 text-sm disabled:opacity-40">Сохранить черновик</button>
            {currentDay.published ? <button disabled={!loaded || saving} onClick={() => void save("unpublish")} className="min-h-11 rounded-xl border border-white/15 px-4 text-sm disabled:opacity-40">Снять с публикации</button> : <button disabled={!loaded || saving || !currentDay.title.trim()} onClick={() => void save("publish")} className="min-h-11 rounded-xl bg-[#d8bd70] px-4 text-sm font-semibold text-[#11170f] disabled:opacity-40">Опубликовать день</button>}
          </div>
        </section>

        <div className="space-y-5">
          <section className="rounded-2xl border border-[#d4bf7b]/20 bg-[radial-gradient(ellipse_at_top_right,rgba(207,185,105,.1),transparent_55%),linear-gradient(115deg,#10251a,#08130d)] p-5">
            <p className="text-[10px] tracking-[.24em] text-[#d8c47e]">PREVIEW • ДВЕРЬ {currentDay.day}</p>
            <div className="mt-4 flex min-h-36 items-center justify-center rounded-2xl border border-[#d6bc70]/30 bg-black/20">
              {currentDay.imageUrl ? <Image src={currentDay.imageUrl} alt="" width={112} height={112} unoptimized className="max-h-28 max-w-[65%] object-contain" /> : <span aria-hidden="true" className="text-5xl text-[#d8bd70]">{currentDay.day}</span>}
            </div>
            <h3 className="mt-4 text-lg font-semibold">{currentDay.title || "Название дня"}</h3>
            <p className="mt-1 text-sm text-white/65">{currentDay.description || "Здесь будет описание подарка."}</p>
            <p className="mt-3 text-[10px] uppercase tracking-[.18em] text-white/40">{currentDay.published ? "Опубликовано" : "Черновик • игрокам не виден"}</p>
          </section>
          <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
            <h2 className="font-semibold">Локальная проверка даты</h2><p className="mt-1 text-xs leading-5 text-white/55">Тестовая дата работает только локально и в этом preview. Игроки не могут менять серверное время в production.</p>
            <label className="mt-3 block text-xs text-white/65">Дата и время<input type="datetime-local" value={previewDate} onChange={(event) => setPreviewDate(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white" /></label>
            <a href={`/advent/2026?previewAt=${encodeURIComponent(new Date(previewDate).toISOString())}`} className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-[#d6bc70]/35 px-4 text-sm text-[#e1cc84]">Открыть локальный preview</a>
          </section>
          <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 sm:p-5">
            <h2 className="font-semibold">Выдачи и открытия</h2><p className="mt-1 text-xs text-white/50">Показаны последние {claims.length} записей.</p>
            <div className="mt-3 max-h-80 space-y-2 overflow-auto">{claims.length ? claims.map((claim) => <div key={`${claim.playerId}-${claim.day}`} className="rounded-xl border border-white/[.07] bg-black/20 px-3 py-2 text-xs"><div className="flex justify-between gap-2"><span className="truncate">{claim.playerName}</span><span>День {claim.day}</span></div><p className="mt-1 text-white/45">{claim.rewardGranted ? "Подарок выдан" : "Открыто без трофея"} · {new Date(claim.openedAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}</p></div>) : <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-white/45">Пока нет открытых дверей.</p>}</div>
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
