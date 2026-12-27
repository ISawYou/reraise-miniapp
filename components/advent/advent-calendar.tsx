"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RERAISE_2026_MEDAL_URL } from "@/config/achievement-visuals";
import { getTelegramInitData } from "@/lib/telegram";
import { ensureWrappedAvailable } from "@/features/advent-wrapped-navigation";

type Door = {
  day: number;
  state: "closed" | "available" | "opened" | "expired";
  published: boolean;
  gift: Record<string, unknown> | null;
  openedAt: string | null;
  rewardGranted: boolean;
};
type Gift = {
  day: number;
  title?: string;
  description?: string;
  imageUrl?: string;
  contentType?: string;
  targetUrl?: string;
  message?: string;
  granted?: boolean;
  unavailableReason?: string;
  redemptionCode?: string;
  validUntil?: string;
  giftType?: string;
  itemCode?: string;
  tournamentId?: string;
  eventCode?: string;
  tournamentTitle?: string;
  tournamentStartAt?: string;
  status?: "available" | "used" | "expired";
  redemptionAvailability?: { available: boolean; reason: string | null };
  memorialAwardGranted?: boolean;
  maxDiscount?: number | null;
};
type HistoryItem = { day: number; rewardSnapshot: Gift; rewardGranted: boolean; openedAt: string };

function isYearSummaryGift(gift: Gift) {
  return gift.contentType === "wrapped" || gift.day === 22;
}
function isAnnualCollectibleGift(gift: Gift) {
  return gift.contentType === "annual_collectible" || gift.itemCode === "reraise_2026";
}
function displayGiftTitle(gift: Gift) {
  if (isAnnualCollectibleGift(gift)) return "РЕРЕЙЗ 2026";
  return isYearSummaryGift(gift) ? "Итоги года 2026" : gift.title || "Твой подарок";
}
function displayGiftDescription(gift: Gift) {
  if (isAnnualCollectibleGift(gift)) return "Этот год мы провели вместе. Памятная медаль уже в твоём профиле.";
  return isYearSummaryGift(gift) ? "Твои персональные итоги года: турниры, достижения и яркие моменты в РЕРЕЙЗ." : gift.description;
}

function isTournamentGift(gift: Gift) {
  return Boolean(gift.tournamentId || gift.eventCode) && ["stack_5000", "stack_10000", "free_entry", "free_reentry", "free_addon"].includes(gift.giftType ?? "");
}

function giftStatusText(gift: Gift) {
  if (isAnnualCollectibleGift(gift)) return "Медаль навсегда в профиле";
  if (gift.status === "used") return "Подарок использован";
  if (gift.redemptionAvailability?.available === false) return gift.redemptionAvailability.reason || gift.unavailableReason || "Подарок недоступен";
  if (gift.status === "expired") return "Срок действия истёк";
  return "Подарок доступен";
}

const stateCopy = { closed: "Закрыта", available: "Открой сегодня", opened: "Открыта", expired: "Срок завершён" };

async function request(path: string, init?: RequestInit) {
  const initData = await getTelegramInitData();
  const response = await fetch(path, {
    ...init,
    cache: "no-store",
    credentials: "include",
    headers: { ...(init?.headers ?? {}), ...(initData ? { "x-telegram-init-data": initData } : {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Не удалось выполнить запрос");
  return body;
}

export function AdventCalendar() {
  const [previewAt, setPreviewAt] = useState<string | null>(null);
  const [doors, setDoors] = useState<Door[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState("");
  const [gift, setGift] = useState<Gift | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [wrappedMessage, setWrappedMessage] = useState("");
  const [openingDay, setOpeningDay] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageVisible, setPageVisible] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const suffix = process.env.NODE_ENV === "development" && previewAt ? `?previewAt=${encodeURIComponent(previewAt)}` : "";
      const data = await request(`/api/advent/2026${suffix}`);
      setEnabled(data.enabled === true);
      setStarted(data.started === true);
      setDoors(data.enabled ? data.doors ?? [] : []);
      setHistory(data.history ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить календарь");
    } finally {
      setLoading(false);
    }
  }, [previewAt]);

  useEffect(() => {
    setPreviewAt(new URLSearchParams(window.location.search).get("previewAt"));
    const updateVisibility = () => setPageVisible(document.visibilityState === "visible");
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);
  useEffect(() => { if (previewAt !== null || !window.location.search.includes("previewAt")) void load(); }, [load, previewAt]);
  useEffect(() => {
    if (!gift) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { setGift(null); setWrappedMessage(""); } };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [gift]);

  const open = async (door: Door) => {
    if (door.state === "closed" || door.state === "expired") return;
    if (door.state === "opened" && door.gift) {
      setGift(door.gift as Gift);
      setCopiedCode(null);
      return;
    }
    setOpeningDay(door.day);
    setError("");
    try {
      const suffix = process.env.NODE_ENV === "development" && previewAt ? `?previewAt=${encodeURIComponent(previewAt)}` : "";
      const data = await request(`/api/advent/2026/doors/${door.day}/open${suffix}`, { method: "POST" });
      const claim = data.claim as { rewardSnapshot: Gift; rewardGranted: boolean; openedAt: string };
      const nextGift = { ...claim.rewardSnapshot, granted: claim.rewardGranted };
      setDoors((current) => current.map((item) => item.day === door.day ? { ...item, state: "opened", gift: nextGift, rewardGranted: claim.rewardGranted, openedAt: claim.openedAt } : item));
      setCopiedCode(null);
      setGift(nextGift);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось открыть дверь");
    } finally {
      setOpeningDay(null);
    }
  };

  const orderedDoors = useMemo(() => [...doors].sort((a, b) => a.day - b.day), [doors]);
  const doorLabel = (door: Door) => {
    if (door.state !== "opened") return stateCopy[door.state];
    if (door.day === 28) return "Медаль в профиле";
    if (door.gift?.status === "used") return "Подарок использован";
    if ((door.gift?.redemptionAvailability as Gift["redemptionAvailability"] | undefined)?.available === false) return "Подарок недоступен";
    if (door.gift?.status === "expired") return "Подарок истёк";
    if (door.rewardGranted) return "Подарок получен";
    return "Открыта";
  };

  if (loading) return <main className="min-h-screen bg-[#07120d] px-4 pt-12 text-white"><p className="mx-auto max-w-xl text-sm text-white/60">Загружаем календарь…</p></main>;
  const giftImageUrl = gift && (isAnnualCollectibleGift(gift) ? RERAISE_2026_MEDAL_URL : gift.imageUrl);

  return (
    <main className="advent-page min-h-screen bg-[#07120d] px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] text-white">
      <div aria-hidden="true" className="advent-atmosphere pointer-events-none fixed inset-0" />
      <section className="relative mx-auto max-w-3xl">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm text-[#e2ca83]">← Главная</Link>
        <header className="mb-7 mt-4 text-center">
          <p className="text-[11px] font-semibold tracking-[.34em] text-[#cbb46f]">РЕРЕЙЗ · ЗИМА 2026</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-wide sm:text-4xl">Адвент клуба</h1>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-white/65">Девять дней клуба: 22 декабря — «Итоги года 2026», затем подарки до 30 декабря.</p>
          <div className="mx-auto mt-5 flex w-fit items-center gap-2 rounded-full border border-[#d6bc70]/25 bg-[#0b1c13]/75 px-4 py-2 text-xs text-[#e1cf98]">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#d8bd78] shadow-[0_0_10px_#e8c95b]" />
            22–30 декабря • по Москве
          </div>
        </header>

        {error ? <div role="alert" className="mb-4 rounded-2xl border border-red-300/20 bg-red-950/30 p-4 text-sm text-red-100"><p>{error}</p><button className="mt-2 underline" onClick={() => void load()}>Повторить</button></div> : null}
        {enabled === false ? <div className="rounded-3xl border border-[#d6bc70]/20 bg-[#0b1c13] p-6 text-center"><h2 className="text-lg font-semibold">{history.length ? "История подарков · Адвент 2026" : "Календарь пока не открыт клубом"}</h2><p className="mt-2 text-sm text-white/60">{history.length ? "Полученные подарки сохранены и доступны для просмотра." : "Попробуйте зайти сюда позже."}</p>{history.length ? <div className="mt-4 space-y-2 text-left">{history.map((item) => <button key={item.day} onClick={() => setGift(item.rewardSnapshot)} className="flex min-h-12 w-full items-center justify-between rounded-xl border border-white/10 px-3 text-sm"><span>Дверь {item.day} · {item.rewardSnapshot.title || "Подарок"}</span><span className="text-[#d8bd70]">Посмотреть →</span></button>)}</div> : <button className="mt-4 rounded-xl border border-white/15 px-4 py-2 text-sm" onClick={() => void load()}>Проверить ещё раз</button>}</div> : null}

        {enabled && !started ? <div className="rounded-3xl border border-[#d6bc70]/20 bg-[#0b1c13] p-6 text-center"><h2 className="text-lg font-semibold">Календарь откроется 22 декабря</h2><p className="mt-2 text-sm text-white/60">Двери Адвента РЕРЕЙЗ появятся в начале дня по московскому времени.</p></div> : null}

        {enabled && started ? <div className="advent-door-grid grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {orderedDoors.map((door) => (
            <button
              key={door.day}
              type="button"
              onClick={() => void open(door)}
              disabled={door.state === "closed" || door.state === "expired" || openingDay === door.day}
              aria-label={`Дверь ${door.day} декабря: ${doorLabel(door)}`}
              className={`advent-door relative flex min-h-36 flex-col items-center justify-center overflow-hidden rounded-[24px] border p-3 text-center transition duration-300 sm:min-h-44 ${door.state === "available" ? `advent-door-available ${pageVisible ? "is-visible" : ""} border-[#e4c96e]/75` : door.state === "opened" ? "border-[#78967d]/45 bg-[#10231a]" : "border-white/10 bg-[#0a1710]/85 disabled:cursor-not-allowed"}`}
            >
              <span aria-hidden="true" className="absolute inset-[5px] rounded-[19px] border border-white/[.06]" />
              <span aria-hidden="true" className="absolute right-3 top-2 text-[10px] tracking-[.14em] text-[#d2bb78]/60">ДЕКАБРЯ</span>
              <span className={`relative mt-2 text-5xl font-semibold tabular-nums ${door.state === "available" ? "text-[#f0d47a]" : "text-white/85"}`}>{door.day}</span>
              <span className="relative mt-2 text-[11px] font-medium text-white/60">{openingDay === door.day ? "Открываем…" : doorLabel(door)}</span>
              {door.state === "opened" ? <span aria-hidden="true" className="relative mt-2 text-[#dbc477]">✦</span> : null}
            </button>
          ))}
        </div> : null}
        {enabled && history.length > 0 ? <section aria-labelledby="advent-history-title" className="relative mt-8 rounded-3xl border border-[#d6bc70]/20 bg-[#0b1c13]/90 p-4 sm:p-5">
          <h2 id="advent-history-title" className="text-lg font-semibold text-[#f1e4bc]">Мои подарки и история</h2>
          <p className="mt-1 text-xs text-white/55">Условия и коды сохраняются здесь после открытия двери.</p>
          <div className="mt-4 space-y-2">{history.map((item) => <button key={item.day} onClick={() => setGift(item.rewardSnapshot)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-3 text-left text-sm">
            <span><span className="block font-medium">{item.day} декабря · {displayGiftTitle(item.rewardSnapshot)}</span><span className="mt-1 block text-xs text-white/50">{giftStatusText(item.rewardSnapshot)}{!isTournamentGift(item.rewardSnapshot) && item.rewardSnapshot.validUntil ? ` · до ${new Date(item.rewardSnapshot.validUntil).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" })}` : ""}</span></span>
            <span className="shrink-0 text-xs text-[#d8bd70]">{item.rewardSnapshot.redemptionCode || "Подробнее"} →</span>
          </button>)}</div>
        </section> : null}
        <p className="relative mt-6 text-center text-xs leading-5 text-white/40">Подарки, которые ты уже открыл, останутся доступны для просмотра.</p>
      </section>

      {gift ? <div className="advent-gift-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) { setGift(null); setWrappedMessage(""); } }}>
        <section role="dialog" aria-modal="true" aria-labelledby="advent-gift-title" className="advent-gift-card relative max-h-[90dvh] w-full max-w-md overflow-auto rounded-[28px] border border-[#d9c477]/55 bg-[radial-gradient(ellipse_at_top,#193b29,#07120d_68%)] p-6 text-center shadow-[0_24px_100px_rgba(0,0,0,.7)]">
          <button type="button" className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-white/70" aria-label="Закрыть подарок" onClick={() => { setGift(null); setWrappedMessage(""); }}>×</button>
          <p className="text-[10px] tracking-[.3em] text-[#d3bd77]">ДВЕРЬ {gift.day} · РЕРЕЙЗ</p>
          {giftImageUrl ? <Image src={giftImageUrl} alt="" width={160} height={160} unoptimized className="mx-auto mt-5 max-h-40 max-w-full object-contain" /> : <div aria-hidden="true" className="mx-auto mt-5 flex h-20 w-20 items-center justify-center rounded-full border border-[#d7bf72]/50 bg-[#10261a] text-3xl text-[#e0c779]">✦</div>}
          <h2 id="advent-gift-title" className="mt-5 text-2xl font-semibold text-[#f1e4bc]">{displayGiftTitle(gift)}</h2>
          {displayGiftDescription(gift) ? <p className="mt-3 text-sm leading-6 text-white/70">{displayGiftDescription(gift)}</p> : null}
          {!isYearSummaryGift(gift) && gift.message?.trim() && gift.message.trim() !== gift.description?.trim() ? <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-white/80">{gift.message}</p> : null}
          {gift.redemptionCode ? <div className="mt-5 rounded-xl border border-[#d6bc70]/30 bg-black/25 p-3"><p className="text-[10px] tracking-[.18em] text-[#d8c47e]">КОД ПОДАРКА</p><p className="mt-1 font-mono text-lg font-semibold tracking-wider">{gift.redemptionCode}</p><button type="button" className="mt-2 min-h-9 rounded-lg border border-[#d6bc70]/30 px-3 text-xs text-[#ead58a]" onClick={async () => { try { await navigator.clipboard.writeText(gift.redemptionCode!); setCopiedCode(gift.redemptionCode!); } catch { setCopiedCode(null); } }}>{copiedCode === gift.redemptionCode ? "Скопировано" : "Скопировать код"}</button><p className="mt-2 text-xs text-white/55">Покажи подарок администратору клуба. {isTournamentGift(gift) ? "Действует только на привязанном турнире." : `Действует до ${gift.validUntil ? new Date(gift.validUntil).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" }) : "указанной даты"}.`} Статус: {giftStatusText(gift)}.</p></div> : null}
          {isTournamentGift(gift) ? <p className="mt-3 rounded-xl border border-[#d6bc70]/20 bg-black/20 p-3 text-left text-xs leading-5 text-[#e2cf91]">Действует только на турнире «{gift.tournamentTitle || "указанный турнир"}»{gift.tournamentStartAt ? ` · ${new Date(gift.tournamentStartAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })} МСК` : ""}.<br />Код не переносится на другие события. Для входа и add-on сохраняются ограничения соответствующего этапа; сотрудник клуба подтверждает применение. Подарок сам не меняет стек, цену, рейтинг или результаты.</p> : null}
          {gift.redemptionAvailability?.available === false ? <p role="status" className="mt-4 rounded-xl border border-amber-300/25 bg-amber-950/25 p-3 text-sm text-[#ead58a]">{gift.redemptionAvailability.reason || gift.unavailableReason || "Подарок недоступен"}</p> : null}
          {isAnnualCollectibleGift(gift) ? <p className="mt-4 rounded-xl border border-[#d6bc70]/25 bg-[#d6bc70]/[.07] p-3 text-sm text-[#ead58a]">Памятная медаль уже добавлена в твой профиль и останется там навсегда.</p> : null}
          {gift.day === 30 && gift.memorialAwardGranted ? <p className="mt-4 rounded-xl border border-[#d6bc70]/25 bg-[#d6bc70]/[.07] p-3 text-sm text-[#ead58a]">Памятная награда РЕРЕЙЗ 2026 также добавлена в твой профиль.</p> : null}
          {gift.granted === false ? <p className="mt-4 rounded-xl border border-[#d8bd78]/20 bg-black/20 p-3 text-sm text-[#e3d4a9]">{gift.unavailableReason || "Подарок пока недоступен"}</p> : null}
          {isYearSummaryGift(gift) && gift.targetUrl ? <div className="mt-5">
            {wrappedMessage ? <p role="status" className="mb-3 text-sm text-white/65">{wrappedMessage}</p> : null}
            <Link href={gift.targetUrl} onClick={async (event) => {
              event.preventDefault();
              try {
                const initData = await getTelegramInitData();
                // Wrapped's server endpoint authenticates the canonical
                // reraise_session cookie. Exchange verified Mini App initData
                // through the existing auth route before probing that endpoint.
                const available = await ensureWrappedAvailable(initData);
                if (!available) throw new Error("Итоги года пока недоступны");
                window.location.assign(gift.targetUrl!);
              } catch {
                setWrappedMessage("Итоги года пока недоступны. Попробуй перейти позже.");
              }
            }} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#d9bd68] px-5 font-semibold text-[#11170f]">Посмотреть итоги года</Link>
          </div> : null}
          {isAnnualCollectibleGift(gift) && gift.targetUrl ? <div className="mt-5">
            <Link href={gift.targetUrl} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#d9bd68] px-5 font-semibold text-[#11170f]">Перейти в профиль</Link>
          </div> : null}
          {typeof gift.maxDiscount === "number" ? <p className="mt-2 text-xs text-white/50">Скидка ограничена суммой {gift.maxDiscount} ₽ и учитывается однократно при подтверждении сотрудником клуба.</p> : null}
        </section>
      </div> : null}
    </main>
  );
}

export function AdventHomePromo({ playerId }: { playerId: string }) {
  const [visible, setVisible] = useState(false);
  const [label, setLabel] = useState("Открыть календарь");
  const [promptDoor, setPromptDoor] = useState<number | null>(null);
  const [promptDate, setPromptDate] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await request("/api/advent/2026");
        if (!active || data.enabled !== true || data.started !== true || data.ended === true) return;
        const availableDoors = (data.doors as Door[]).filter((door) => door.state === "available");
        const moscowDay = typeof data.moscowDate === "string" ? Number(data.moscowDate.slice(-2)) : 0;
        const todayAvailable = availableDoors.some((door) => door.day === moscowDay);
        setLabel(todayAvailable ? "Открой подарок дня" : "Смотреть календарь");
        setVisible(true);
        if (availableDoors.length && typeof data.moscowDate === "string") {
          const key = `reraise.advent.prompt.${playerId}.${data.moscowDate}`;
          setPromptDate(data.moscowDate);
          try { if (window.localStorage.getItem(key) !== "dismissed") setPromptDoor(availableDoors[0].day); }
          catch { setPromptDoor(availableDoors[0].day); }
        }
      } catch {
        if (active) setVisible(false);
      }
    })();
    return () => { active = false; };
  }, [playerId]);
  const dismissPrompt = () => {
    try { if (promptDate) window.localStorage.setItem(`reraise.advent.prompt.${playerId}.${promptDate}`, "dismissed"); } catch { /* the persistent calendar link remains available */ }
    setPromptDoor(null);
  };
  if (!visible) return null;
  return <>
    <Link href="/advent/2026" data-testid="home-advent-promo" className="advent-home-promo group relative mb-3 flex min-h-[68px] items-center justify-between overflow-hidden rounded-2xl border border-[#d7bf72]/45 bg-[radial-gradient(ellipse_at_72%_10%,rgba(229,199,105,.18),transparent_46%),linear-gradient(115deg,#12311f,#08130d)] px-3 py-2.5 shadow-[0_10px_35px_rgba(0,0,0,.32)]">
      <span aria-hidden="true" className="pointer-events-none absolute -right-4 -top-5 h-20 w-20 rounded-full bg-[#d7bd64]/10 blur-xl" />
      <span className="relative flex min-w-0 items-center gap-3">
        <svg aria-hidden="true" viewBox="0 0 64 64" className="h-12 w-12 shrink-0 drop-shadow-[0_4px_7px_rgba(0,0,0,.5)]">
          <defs><linearGradient id="advent-box" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#2c7650"/><stop offset="1" stopColor="#0b2a1b"/></linearGradient><linearGradient id="advent-ribbon" x1="0" x2="1"><stop stopColor="#fff0ad"/><stop offset=".48" stopColor="#d4b356"/><stop offset="1" stopColor="#f2dc8f"/></linearGradient></defs>
          <path d="M11 26 32 17l21 9v27H11z" fill="url(#advent-box)" stroke="#d7bf72" strokeWidth="1.5"/><path d="m11 26 21 9 21-9M32 35v18" fill="none" stroke="#e9d27f" strokeOpacity=".7" strokeWidth="1.2"/><path d="M28 20c-10-1-11-8-6-9 5-1 9 7 10 9 1-3 5-10 10-9 5 1 4 8-6 9" fill="none" stroke="url(#advent-ribbon)" strokeWidth="3" strokeLinecap="round"/><path d="M29 20h6v33h-6zM9 24h46v6H9z" fill="url(#advent-ribbon)"/><path d="M19 18l1-2m24 3 2-3M8 16l1-2" stroke="#f7edc8" strokeLinecap="round"/>
        </svg>
        <span className="min-w-0"><span className="block truncate text-[10px] font-semibold tracking-[.16em] text-[#e4d28f]">Новогодний адвент РЕРЕЙЗ</span><span className="mt-1 block text-sm font-semibold text-white">{label}</span></span>
      </span>
      <span aria-hidden="true" className="relative ml-2 shrink-0 text-xl text-[#f0d47a] transition-transform group-hover:translate-x-1">→</span>
    </Link>
    {promptDoor ? <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) dismissPrompt(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="advent-welcome-title" className="advent-welcome-card w-full max-w-md rounded-[28px] border border-[#d9c477]/55 bg-[radial-gradient(ellipse_at_top,#193b29,#07120d_68%)] p-6 text-center shadow-[0_24px_100px_rgba(0,0,0,.7)]">
        <p className="text-[10px] tracking-[.3em] text-[#d3bd77]">РЕРЕЙЗ · {promptDoor} ДЕКАБРЯ</p><h2 id="advent-welcome-title" className="mt-3 text-2xl font-semibold text-[#f1e4bc]">Твой новогодний календарь уже здесь</h2><p className="mt-3 text-sm leading-6 text-white/70">Дверь {promptDoor} ждёт тебя. Открой календарь и посмотри, что приготовил клуб.</p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center"><Link href="/advent/2026" onClick={dismissPrompt} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#d9bd68] px-5 font-semibold text-[#11170f]">Открыть календарь</Link><button type="button" onClick={dismissPrompt} className="min-h-12 rounded-xl border border-white/15 px-5 text-sm text-white/75">Позже сегодня</button></div>
      </section>
    </div> : null}
  </>;
}
