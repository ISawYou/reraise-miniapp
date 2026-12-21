"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnnualPlayerStatistics } from "@/features/annual-statistics";
import { getTelegramWebApp } from "@/lib/telegram";

export type WrappedData = Pick<AnnualPlayerStatistics, "player" | "hasHistory" | "tournaments" | "wins" | "topThree" | "winRate" | "ratingPoints" | "firstTournament" | "favoriteFormat" | "strongestFormat" | "formatsPlayed" | "formatsWon" | "mostActiveMonth" | "formatWins" | "achievements" | "comparisons" | "bestResults"> & { asOf?: string };
type Props = { initialPreview?: WrappedData; previewProfiles?: WrappedData[]; initialFinal?: boolean };
type Story = { id: string; tone: "intro" | "date" | "number" | "gold" | "format" | "month" | "compare" | "trophy" | "outro"; eyebrow?: string; title: string; body?: string; value?: string; image?: string; note?: string };

export function createWrappedStories(data: WrappedData): Story[] {
  const name = data.player.displayName.split(/\s+/)[0];
  if (!data.hasHistory) return [
    { id: "welcome", tone: "intro", eyebrow: "РЕРЕЙЗ · 2026", title: `${name}, это только начало`, body: "Твоё место за столом уже ждёт. В следующем году здесь появится история, которую напишешь ты." },
    { id: "invite", tone: "outro", eyebrow: "ТВОЯ ИСТОРИЯ НАЧИНАЕТСЯ", title: "Увидимся за столом", body: "Первый турнир станет первой главой.", value: "2027" },
  ];
  const result: Story[] = [{ id: "intro", tone: "intro", eyebrow: "ТВОЙ ГОД В РЕРЕЙЗ", title: `${name}, твой год за столом`, body: "Вот каким запомнился твой покерный 2026." }];
  if (data.firstTournament) result.push({ id: "first", tone: "date", eyebrow: "ПЕРВАЯ ГЛАВА", title: "С этого всё началось", body: "Твой первый турнир года", value: data.firstTournament });
  if (data.tournaments) result.push({ id: "scale", tone: "number", eyebrow: "ГОД В ИГРЕ", title: "Ты возвращался снова", value: String(data.tournaments), body: `${data.tournaments} ${tournamentWord(data.tournaments)} за год` });
  if (data.wins) result.push({ id: "wins", tone: "gold", eyebrow: "ТВОИ ПОБЕДЫ", title: data.wins > 1 ? "И каждый раз — первый" : "Однажды всё сложилось", value: String(data.wins), body: `${data.wins} ${winWord(data.wins)} в турнирах` });
  if (data.bestResults.length) result.push({ id: "best", tone: "trophy", eyebrow: "МОМЕНТЫ ГОДА", title: "Эти финиши хочется помнить", body: data.bestResults.slice(0, 3).map((item) => `${item.place === 1 ? "Победа" : `${item.place}-е место`} · ${item.title}`).join("\n") });
  if (data.tournaments >= 5 && data.topThree > data.wins) result.push({ id: "top3", tone: "number", eyebrow: "БЛИЖЕ К ВЕРШИНЕ", title: "Ты часто был в борьбе до конца", value: String(data.topThree), body: "раз попал в тройку лучших" });
  if (data.ratingPoints > 0) result.push({ id: "points", tone: "gold", eyebrow: "ОЧКИ ТВОЕГО ГОДА", title: "Каждая игра добавила свой штрих", value: data.ratingPoints.toLocaleString("ru-RU"), body: "рейтинговых очков начислено за 2026" });
  if (data.favoriteFormat) result.push({ id: "favorite", tone: "format", eyebrow: "ТВОЙ ВЫБОР", title: "За этим столом ты бывал чаще", value: data.favoriteFormat.name, body: `${data.favoriteFormat.count} ${tournamentWord(data.favoriteFormat.count)}`, image: `/trophies/formats/${formatAsset(data.favoriteFormat.name)}.png` });
  if (data.strongestFormat && data.strongestFormat.wins && data.strongestFormat.name !== data.favoriteFormat?.name) result.push({ id: "strongest", tone: "gold", eyebrow: "ТВОЯ СИЛЬНАЯ СТОРОНА", title: "Формат, где получалось чаще", value: data.strongestFormat.name, body: `${data.strongestFormat.wins} побед из ${data.strongestFormat.played}` });
  if (data.formatsPlayed > 1) result.push({ id: "range", tone: "format", eyebrow: "ШИРОТА ИГРЫ", title: "Ты не застрял за одним столом", value: `${data.formatsPlayed} форматов`, body: data.formatsWon ? `Побеждал в ${data.formatsWon} форматах:\n${data.formatWins.slice(0, 3).map((item) => `${item.format} · ${item.count} ${winWord(item.count)}`).join("\n")}` : "Каждый новый формат — новая история." });
  if (data.mostActiveMonth) result.push({ id: "month", tone: "month", eyebrow: "ТВОЙ РИТМ", title: `Чаще всего ты играл в ${data.mostActiveMonth.name}`, value: String(data.mostActiveMonth.count), body: `${data.mostActiveMonth.count} ${tournamentWord(data.mostActiveMonth.count)} за месяц` });
  if (data.comparisons.length) { const item = [...data.comparisons].sort((a, b) => Number(b.detail.match(/перцентиль (\d+)%/)?.[1] ?? 0) - Number(a.detail.match(/перцентиль (\d+)%/)?.[1] ?? 0))[0]; result.push({ id: "club", tone: "compare", eyebrow: "ЗА ОДНИМ СТОЛОМ", title: "Твой год выделился", value: item.detail, body: item.title }); }
  const earnedAchievements = data.achievements.filter((item) => item.name.trim());
  if (earnedAchievements.length) result.push({ id: "trophies", tone: "trophy", eyebrow: "НАГРАДЫ 2026", title: "Достижения, сохранённые в профиле", body: earnedAchievements.slice(0, 3).map((item) => item.name).join("\n") });
  result.push({ id: "outro", tone: "outro", eyebrow: "ТВОЙ RERAISE WRAPPED", title: "Следующая глава — за тобой", body: `${data.tournaments} ${tournamentWord(data.tournaments)} · ${data.wins} ${winWord(data.wins)}`, value: "2026" });
  return result;
}

function formatAsset(name: string) { return ({ "Классика": "classic", "Феникс": "phoenix", "Глубокий стек": "deep-stack", "Баунти": "bounty", "Босс Баунти": "boss-bounty", "Победи на баттоне": "win-the-button", "Мистери Баунти": "mystery-bounty", "Крейзи Пайнэппл": "crazy-pineapple", "Бомб-пот": "bomb-pot", "Фриролл": "free-roll", "Омаха / Холдем микс": "omaha-holdem-mix", "Прогрессивный нокаут": "progressive-knockout", "Main Event": "boost-rating", "Финал квалификации": "qualification-final" } as Record<string, string>)[name] ?? "classic"; }
function tournamentWord(count: number) { const n = Math.abs(count) % 100; const last = n % 10; return n >= 11 && n <= 14 ? "турниров" : last === 1 ? "турнир" : last >= 2 && last <= 4 ? "турнира" : "турниров"; }
function winWord(count: number) { const n = Math.abs(count) % 100; const last = n % 10; return n >= 11 && n <= 14 ? "побед" : last === 1 ? "победа" : last >= 2 && last <= 4 ? "победы" : "побед"; }

export function WrappedStories({ initialPreview, previewProfiles = [], initialFinal = false }: Props) {
  const [data, setData] = useState<WrappedData | null>(initialPreview ?? null);
  const [loading, setLoading] = useState(!initialPreview);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(() => initialFinal && initialPreview ? createWrappedStories(initialPreview).length - 1 : 0);
  const startX = useRef<number | null>(null);
  const stories = useMemo(() => data ? createWrappedStories(data) : [], [data]);
  const story = stories[index];
  const setProfile = useCallback((next: WrappedData) => { setData(next); setIndex(0); }, []);

  useEffect(() => {
    if (initialPreview) return;
    fetch("/api/wrapped/2026", { credentials: "include", cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error(response.status === 401 ? "Войди в профиль, чтобы открыть свою историю." : "Не удалось загрузить историю. Попробуй ещё раз.");
      return response.json() as Promise<AnnualPlayerStatistics>;
    }).then((result) => setData(result)).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Ошибка загрузки.")).finally(() => setLoading(false));
  }, [initialPreview]);
  const next = useCallback(() => setIndex((current) => Math.min(current + 1, stories.length - 1)), [stories.length]);
  const previous = useCallback(() => setIndex((current) => Math.max(0, current - 1)), []);
  const close = useCallback(() => { if (typeof window !== "undefined" && window.history.length > 1) window.history.back(); else window.location.assign("/"); }, []);
  useEffect(() => {
    const app = getTelegramWebApp() as (ReturnType<typeof getTelegramWebApp> & { BackButton?: { show?: () => void; hide?: () => void; onClick?: (cb: () => void) => void; offClick?: (cb: () => void) => void } }) | null;
    if (!app?.BackButton) return;
    const onBack = () => close(); app.BackButton.show?.(); app.BackButton.onClick?.(onBack);
    return () => { app.BackButton?.offClick?.(onBack); app.BackButton?.hide?.(); };
  }, [close]);
  const share = async () => {
    if (!data) return;
    const canvas = document.createElement("canvas"); canvas.width = 1080; canvas.height = 1350;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const bg = ctx.createLinearGradient(0, 0, 900, 1350); bg.addColorStop(0, "#102d23"); bg.addColorStop(1, "#050908"); ctx.fillStyle = bg; ctx.fillRect(0, 0, 1080, 1350);
    ctx.strokeStyle = "rgba(217,184,111,.5)"; ctx.lineWidth = 2; ctx.strokeRect(54, 54, 972, 1242);
    ctx.fillStyle = "#d9b86f"; ctx.font = "500 30px Arial"; ctx.fillText("Р Е Р Е Й З", 96, 142);
    ctx.fillStyle = "#f6f1e4"; ctx.font = "500 74px Arial"; ctx.fillText("ТВОЙ ГОД", 96, 290); ctx.fillText("В РЕРЕЙЗ", 96, 380);
    ctx.fillStyle = "#d9b86f"; ctx.font = "700 182px Arial"; ctx.fillText(String(data.wins), 90, 660);
    ctx.fillStyle = "#f6f1e4"; ctx.font = "40px Arial"; ctx.fillText(winWord(data.wins).toLocaleUpperCase("ru-RU"), 104, 730);
    ctx.fillStyle = "rgba(246,241,228,.8)"; ctx.font = "32px Arial"; ctx.fillText(`${data.tournaments} ${tournamentWord(data.tournaments).toLocaleUpperCase("ru-RU")}  ·  ${data.topThree} ТОП-3`, 96, 844);
    ctx.save(); ctx.beginPath(); ctx.arc(131, 1055, 37, 0, Math.PI * 2); ctx.fillStyle = "#20382b"; ctx.fill(); ctx.strokeStyle = "#d9b86f"; ctx.lineWidth = 2; ctx.stroke();
    let hasImage = false;
    if (data.player.avatarUrl?.startsWith("/")) {
      try { const avatar = new window.Image(); avatar.src = data.player.avatarUrl; await new Promise<void>((resolve, reject) => { avatar.onload = () => resolve(); avatar.onerror = () => reject(new Error("avatar unavailable")); }); ctx.clip(); ctx.drawImage(avatar, 94, 1018, 74, 74); hasImage = true; } catch { hasImage = false; }
    }
    if (!hasImage) { ctx.fillStyle = "#d9b86f"; ctx.font = "32px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(data.player.displayName.slice(0, 1).toLocaleUpperCase("ru-RU"), 131, 1055); }
    ctx.restore(); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#f6f1e4"; ctx.font = "48px Arial"; ctx.fillText(data.player.displayName.slice(0, 22), 194, 1050);
    ctx.fillStyle = "rgba(246,241,228,.7)"; ctx.font = "26px Arial"; ctx.fillText(data.player.username ? `@${data.player.username}` : `${data.tournaments} турниров · ${data.topThree} топ-3`, 194, 1092);
    ctx.fillStyle = "#d9b86f"; ctx.font = "32px Arial"; ctx.fillText("RERAISE · re-raise.ru", 96, 1206); ctx.fillStyle = "rgba(246,241,228,.75)"; ctx.fillText("2026", 858, 1206);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")); if (!blob) return;
    const file = new File([blob], "reraise-wrapped-2026.png", { type: "image/png" });
    try { if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: "Мой год в РЕРЕЙЗ" }); else { const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = file.name; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 500); } } catch (reason) { if ((reason as DOMException)?.name !== "AbortError") { const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = file.name; link.click(); } }
  };

  if (loading) return <div className="wrapped-shell grid place-items-center"><div className="text-center"><div className="wrapped-spinner mx-auto"/><p className="mt-5 text-sm text-white/60">Собираем твою историю…</p></div></div>;
  if (error || !data || !story) return <main className="wrapped-shell grid place-items-center px-7 text-center"><div><p className="text-lg">{error || "История не найдена"}</p><Link className="mt-7 inline-block rounded-full border border-white/20 px-5 py-3" href="/">На главную</Link></div></main>;

  return <main className="wrapped-shell wrapped-grain" onTouchStart={(event) => { startX.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => { if (startX.current === null) return; const delta = event.changedTouches[0]!.clientX - startX.current; if (Math.abs(delta) > 48) { if (delta < 0) next(); else previous(); } startX.current = null; }}>
    <div className="wrapped-progress" aria-label={`История ${index + 1} из ${stories.length}`}>{stories.map((item, position) => <button key={item.id} aria-label={`История ${position + 1}`} onClick={() => setIndex(position)}><span className={position <= index ? "is-filled" : ""}/></button>)}</div>
    <button className="wrapped-close" onClick={close} aria-label="Закрыть историю"><span aria-hidden="true">×</span></button>
    {previewProfiles.length > 0 && <label className="wrapped-preview-label">ПРЕВЬЮ ПЕРСОНАЖА<select aria-label="Синтетический профиль" value={data.player.id} onChange={(event) => { const selected = previewProfiles.find((item) => item.player.id === event.target.value); if (selected) setProfile(selected); }}>{previewProfiles.map((item) => <option key={item.player.id} value={item.player.id}>{item.player.displayName} · {item.tournaments} турн.</option>)}</select></label>}
    <button className="wrapped-tap wrapped-tap-left" aria-label="Предыдущая история" onClick={previous}/><button className="wrapped-tap wrapped-tap-right" aria-label="Следующая история" onClick={next}/>
    <section key={story.id} className={`wrapped-story wrapped-${story.tone}`} aria-live="polite">
      <div className="wrapped-light wrapped-light-one"/><div className="wrapped-light wrapped-light-two"/><div className="wrapped-snow" aria-hidden="true">✧　·　　 ✦　　·　　✧<br/>　·　　✧　　·　　 ✦</div>
      {story.eyebrow && <p className="wrapped-eyebrow">{story.eyebrow}</p>}
      <h1 className="wrapped-title">{story.title}</h1>
      {story.image && <div className="wrapped-format-art"><Image src={story.image} alt="" width={220} height={220} priority/></div>}
      {story.value && <p className={`wrapped-value ${story.value.length > 12 ? "wrapped-value-words" : ""}`}>{story.value}</p>}
      {story.body && <p className="wrapped-copy">{story.body.split("\n").map((line, i) => <span key={i}>{line}</span>)}</p>}
      {story.id === "outro" && <div className="wrapped-card-actions"><button onClick={share}>Сохранить карточку</button><button className="wrapped-replay" onClick={() => setIndex(0)}>↺ Повторить историю</button></div>}
      {story.id === "outro" && <div className="wrapped-player-card"><div className="wrapped-avatar">{data.player.avatarUrl ? <Image src={data.player.avatarUrl} alt="" width={48} height={48} unoptimized/> : <span>{data.player.displayName.slice(0, 1)}</span>}</div><div><strong>{data.player.displayName}</strong><small>{data.asOf ? `Данные на ${new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long" }).format(new Date(data.asOf))}` : "История 2026"}</small></div></div>}
      <p className="wrapped-brand">RERAISE <span>·</span> 2026</p>
    </section>
    <div className="wrapped-hint" aria-hidden="true">{index + 1 < stories.length ? "НАЖМИ, ЧТОБЫ ПРОДОЛЖИТЬ" : "ТВОЯ ИСТОРИЯ · RERAISE.RU"}</div>
  </main>;
}
