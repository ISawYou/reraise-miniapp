"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AchievementVisual } from "@/components/achievements/achievement-visual";
import { ACHIEVEMENT_ASSET_KEYS, getDefaultAchievementVisual, type AchievementVisualConfig } from "@/config/achievement-visuals";
import { DEFAULT_TOURNAMENT_VISUALS, TOURNAMENT_VISUAL_TYPES, getDefaultTournamentVisual, type TournamentVisualConfig } from "@/config/tournament-visuals";
import { TOURNAMENT_TROPHY_FORMATS } from "@/features/tournament-trophies";
import type { AnnualPlayerStatistics, AnnualTournamentHighlight } from "@/features/annual-statistics";
import { fetchTournamentVisualConfigs } from "@/lib/tournament-visuals-client";
import { getTelegramWebApp } from "@/lib/telegram";

export type WrappedTrophy = { slug: string; name: string; image: string; count: number };
export type WrappedData = Pick<AnnualPlayerStatistics,
  "player" | "hasHistory" | "tournaments" | "wins" | "topThree" | "winRate" | "ratingPoints" |
  "firstTournament" | "firstTournamentDetails" | "favoriteFormat" | "strongestFormat" | "formatsPlayed" |
  "formatsWon" | "mostActiveMonth" | "formatWins" | "formatActivity" | "activityByMonth" |
  "achievements" | "comparisons" | "bestResults"> & {
    asOf?: string;
    previewTrophies?: WrappedTrophy[];
  };
type Props = { initialPreview?: WrappedData; previewProfiles?: WrappedData[]; initialFinal?: boolean };
type StoryId = "welcome" | "invite" | "intro" | "first" | "scale" | "wins" | "best" | "top3" | "favorite" | "strongest" | "formats" | "month" | "club" | "achievements" | "outro";
type Story = { id: StoryId; eyebrow: string; title: string; body?: string; value?: string; comparisonKey?: string };
type TrophyPayload = { trophies?: Array<{ slug: string; name: string; image: string; count: number; earned: boolean }> };
type AchievementPayload = { visuals?: AchievementVisualConfig[] };

const DEFAULT_TOURNAMENT_CONFIGS = Object.fromEntries(
  TOURNAMENT_VISUAL_TYPES.map((type) => [type, getDefaultTournamentVisual(type)]),
);
const DEFAULT_ACHIEVEMENT_CONFIGS = Object.fromEntries(
  ACHIEVEMENT_ASSET_KEYS.map((key) => [key, getDefaultAchievementVisual(key)]),
);

function tournamentWord(count: number) {
  const n = Math.abs(count) % 100; const last = n % 10;
  return n >= 11 && n <= 14 ? "турниров" : last === 1 ? "турнир" : last >= 2 && last <= 4 ? "турнира" : "турниров";
}
function winWord(count: number) {
  const n = Math.abs(count) % 100; const last = n % 10;
  return n >= 11 && n <= 14 ? "побед" : last === 1 ? "победа" : last >= 2 && last <= 4 ? "победы" : "побед";
}
function resultWord(count: number) {
  const n = Math.abs(count) % 100; const last = n % 10;
  return n >= 11 && n <= 14 ? "результатов" : last === 1 ? "результат" : last >= 2 && last <= 4 ? "результата" : "результатов";
}
function formatWord(count: number) {
  const n = Math.abs(count) % 100; const last = n % 10;
  return n >= 11 && n <= 14 ? "форматов" : last === 1 ? "формат" : last >= 2 && last <= 4 ? "формата" : "форматов";
}
function achievementWord(count: number) {
  const n = Math.abs(count) % 100; const last = n % 10;
  return n >= 11 && n <= 14 ? "достижений" : last === 1 ? "достижение" : last >= 2 && last <= 4 ? "достижения" : "достижений";
}
function occurrenceWord(count: number) {
  const n = Math.abs(count) % 100; const last = n % 10;
  return n >= 11 && n <= 14 ? "раз" : last === 1 ? "раз" : last >= 2 && last <= 4 ? "раза" : "раз";
}
function formatArt(type: string) {
  const trophy = TOURNAMENT_TROPHY_FORMATS.find((format) => format.type === type);
  if (trophy) return `/trophies/formats/${trophy.slug}.png`;
  if (type === "qualification_final") return "/trophies/formats/qualification-final.png";
  return DEFAULT_TOURNAMENT_VISUALS[type as keyof typeof DEFAULT_TOURNAMENT_VISUALS] ?? null;
}
function resultLabel(place: number) { return place === 1 ? "Победа" : `${place}-е место`; }
function tournamentHref(result: AnnualTournamentHighlight) { return `/tournaments/${encodeURIComponent(result.tournamentId)}`; }
function comparisonStory(key: string) {
  switch (key) {
    case "wins": return "Ты побеждал чаще большинства игроков в группе сравнения.";
    case "tournaments": return "Ты возвращался за стол чаще большинства игроков в группе сравнения.";
    case "top3": return "Ты чаще большинства игроков доходил до тройки лидеров.";
    case "winRate": return "Доля твоих побед была выше, чем у большинства игроков в группе сравнения.";
    case "formatsWon": return "Ты побеждал в большем числе форматов, чем большинство игроков в группе сравнения.";
    default: return "Твой год вошёл в число заметных в клубе.";
  }
}

export function createWrappedStories(data: WrappedData): Story[] {
  const name = data.player.displayName.split(/\s+/)[0] || data.player.displayName;
  if (!data.hasHistory) return [
    { id: "welcome", eyebrow: "РЕРЕЙЗ · 2026", title: `${name}, это только начало`, body: "Первый турнир станет первой главой твоей истории в клубе." },
    { id: "invite", eyebrow: "ТВОЯ ИСТОРИЯ НАЧИНАЕТСЯ", title: "Увидимся за столом", body: "Когда появятся первые результаты, мы соберём их в историю.", value: "2027" },
  ];

  const stories: Story[] = [{ id: "intro", eyebrow: "ТВОЙ ГОД В РЕРЕЙЗ", title: `${name}, год, который ты провёл за столом`, body: "Вспомним турниры, встречи и моменты, которые сложились в твой 2026-й." }];
  const first = data.firstTournamentDetails;
  if (first) stories.push({ id: "first", eyebrow: "ПЕРВАЯ ГЛАВА", title: first.title, body: `${first.date} · ${first.formatName} · ${resultLabel(first.place)}`, value: "ТВОЙ ДЕБЮТ" });
  else if (data.firstTournament) stories.push({ id: "first", eyebrow: "ПЕРВАЯ ГЛАВА", title: "С этого всё началось", body: `Твой первый турнир года · ${data.firstTournament}` });
  if (data.tournaments > 0) stories.push({ id: "scale", eyebrow: "ВОЗВРАЩЕНИЯ К СТОЛУ", title: "И снова — в игре", value: String(data.tournaments), body: `${data.tournaments} ${tournamentWord(data.tournaments)} за год` });
  if (data.wins > 0) stories.push({ id: "wins", eyebrow: "ТВОИ ПОБЕДЫ", title: data.wins > 1 ? "Эти вечера закончились твоим именем" : "Один вечер — и первое место", value: String(data.wins), body: `${data.wins} ${winWord(data.wins)} в турнирах` });

  const best = data.bestResults;
  const firstIsOnlyBest = best.length === 1 && first?.tournamentId === best[0]?.tournamentId;
  if (best.length > 0 && !firstIsOnlyBest) stories.push({ id: "best", eyebrow: "МОМЕНТЫ ГОДА", title: "Финиши, к которым хочется вернуться", body: `${best.length} ${resultWord(best.length)} в тройке лучших` });
  if (data.tournaments >= 5 && data.topThree > data.wins) stories.push({ id: "top3", eyebrow: "ДО САМОГО ФИНАЛА", title: "Ты не раз был рядом с вершиной", value: String(data.topThree), body: `${data.topThree} ${occurrenceWord(data.topThree)} в тройке лучших` });
  if (data.favoriteFormat && data.favoriteFormat.count >= 2) stories.push({ id: "favorite", eyebrow: "ТВОЙ ВЫБОР", title: `В ${data.favoriteFormat.name} ты возвращался чаще`, value: String(data.favoriteFormat.count), body: `${data.favoriteFormat.count} ${tournamentWord(data.favoriteFormat.count)}` });
  if (data.strongestFormat?.wins && data.strongestFormat.name !== data.favoriteFormat?.name) stories.push({ id: "strongest", eyebrow: "ФОРМАТ, ГДЕ ПОЛУЧАЛОСЬ", title: data.strongestFormat.name, value: `${data.strongestFormat.wins} из ${data.strongestFormat.played}`, body: "стартов закончились победой" });
  if (data.formatActivity.length > 1) stories.push({ id: "formats", eyebrow: "НОВЫЕ СТОЛЫ", title: `Ты попробовал ${data.formatActivity.length} ${formatWord(data.formatActivity.length)}`, body: data.formatsWon ? `Победы пришли в ${data.formatsWon} ${formatWord(data.formatsWon)}.` : "У каждого формата был свой характер." });
  if (data.mostActiveMonth && data.mostActiveMonth.count >= 2) stories.push({ id: "month", eyebrow: "ТВОЙ РИТМ", title: `В ${data.mostActiveMonth.name} ты был особенно рядом`, value: String(data.mostActiveMonth.count), body: `${data.mostActiveMonth.count} ${tournamentWord(data.mostActiveMonth.count)} за месяц` });
  if (data.comparisons.length) {
    const item = [...data.comparisons].sort((a, b) => Number(b.detail.match(/перцентиль (\d+)%/)?.[1] ?? 0) - Number(a.detail.match(/перцентиль (\d+)%/)?.[1] ?? 0))[0];
    stories.push({ id: "club", eyebrow: "ЗА ОДНИМ СТОЛОМ", title: "Твой год заметили", body: comparisonStory(item.key), comparisonKey: item.key });
  }
  if (data.achievements.length) stories.push({ id: "achievements", eyebrow: "ТВОИ ДОСТИЖЕНИЯ", title: `${data.achievements.length} ${data.achievements.length === 1 ? "глава" : data.achievements.length >= 2 && data.achievements.length <= 4 ? "главы" : "глав"} в коллекции`, body: "Каждое из них отмечает свой шаг." });
  stories.push({ id: "outro", eyebrow: "ТВОЯ ИСТОРИЯ · RERAISE", title: "Следующая глава — за тобой", body: `${data.tournaments} ${tournamentWord(data.tournaments)} · ${data.topThree} ${occurrenceWord(data.topThree)} в тройке`, value: "2026" });
  return stories;
}

export function WrappedStories({ initialPreview, previewProfiles = [], initialFinal = false }: Props) {
  const [data, setData] = useState<WrappedData | null>(initialPreview ?? null);
  const [loading, setLoading] = useState(!initialPreview);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(() => initialFinal && initialPreview ? createWrappedStories(initialPreview).length - 1 : 0);
  const [expanded, setExpanded] = useState(false);
  const [selectedAchievement, setSelectedAchievement] = useState<WrappedData["achievements"][number] | null>(null);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [tournamentVisuals, setTournamentVisuals] = useState<Record<string, TournamentVisualConfig>>(DEFAULT_TOURNAMENT_CONFIGS);
  const [achievementVisuals, setAchievementVisuals] = useState<Record<string, AchievementVisualConfig>>(DEFAULT_ACHIEVEMENT_CONFIGS);
  const [earnedTrophies, setEarnedTrophies] = useState<WrappedTrophy[]>(initialPreview?.previewTrophies ?? []);
  const startX = useRef<number | null>(null);
  const restoredProfile = useRef("");
  const stories = useMemo(() => data ? createWrappedStories(data) : [], [data]);
  const story = stories[index];

  const setProfile = useCallback((next: WrappedData) => {
    setData(next); setEarnedTrophies(next.previewTrophies ?? []); setIndex(0); setExpanded(false);
  }, []);
  useEffect(() => {
    if (initialPreview) return;
    fetch("/api/wrapped/2026", { credentials: "include", cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error(response.status === 401 ? "Войди в профиль, чтобы открыть свою историю." : "Не удалось загрузить историю. Попробуй ещё раз.");
      return response.json() as Promise<AnnualPlayerStatistics>;
    }).then((result) => {
      setData(result);
      const saved = Number(window.sessionStorage.getItem(`reraise-wrapped-2026-slide:${result.player.id}`));
      if (Number.isInteger(saved) && saved > 0) setIndex(saved);
      void fetch(`/api/players/${encodeURIComponent(result.player.id)}/trophies`, { cache: "no-store" })
        .then((response) => response.ok ? response.json() as Promise<TrophyPayload> : null)
        .then((payload) => setEarnedTrophies((payload?.trophies ?? []).filter((item) => item.earned).map(({ slug, name, image, count }) => ({ slug, name, image, count }))))
        .catch(() => setEarnedTrophies([]));
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Ошибка загрузки.")).finally(() => setLoading(false));
  }, [initialPreview]);
  useEffect(() => {
    let active = true;
    void fetchTournamentVisualConfigs().then((configs) => { if (active) setTournamentVisuals({ ...DEFAULT_TOURNAMENT_CONFIGS, ...configs }); });
    void fetch("/api/achievement-visuals").then((response) => response.ok ? response.json() as Promise<AchievementPayload> : null).then((payload) => {
      if (active && payload?.visuals) setAchievementVisuals({ ...DEFAULT_ACHIEVEMENT_CONFIGS, ...Object.fromEntries(payload.visuals.map((visual) => [visual.visualKey, visual])) });
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!data || initialPreview) return;
    const key = `reraise-wrapped-2026-slide:${data.player.id}`;
    if (restoredProfile.current !== key) {
      restoredProfile.current = key;
      return;
    }
    window.sessionStorage.setItem(key, String(index));
  }, [data, index, initialPreview, stories.length]);
  const goTo = useCallback((position: number) => { setIndex(position); setExpanded(false); }, []);
  const next = useCallback(() => goTo(Math.min(index + 1, stories.length - 1)), [goTo, index, stories.length]);
  const previous = useCallback(() => goTo(Math.max(index - 1, 0)), [goTo, index]);
  const close = useCallback(() => { if (typeof window !== "undefined" && window.history.length > 1) window.history.back(); else window.location.assign("/"); }, []);
  useEffect(() => {
    const app = getTelegramWebApp() as (ReturnType<typeof getTelegramWebApp> & { BackButton?: { show?: () => void; hide?: () => void; onClick?: (cb: () => void) => void; offClick?: (cb: () => void) => void } }) | null;
    if (!app?.BackButton) return;
    const onBack = () => close(); app.BackButton.show?.(); app.BackButton.onClick?.(onBack);
    return () => { app.BackButton?.offClick?.(onBack); app.BackButton?.hide?.(); };
  }, [close]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowRight") next();
      if (event.key === "ArrowLeft") previous();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, next, previous]);

  const share = async () => {
    if (!data) return;
    const canvas = document.createElement("canvas"); canvas.width = 1080; canvas.height = 1350;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const bg = ctx.createLinearGradient(0, 0, 1000, 1350); bg.addColorStop(0, "#173a2b"); bg.addColorStop(.58, "#0b1c15"); bg.addColorStop(1, "#030807"); ctx.fillStyle = bg; ctx.fillRect(0, 0, 1080, 1350);
    const glow = ctx.createRadialGradient(820, 400, 30, 820, 400, 600); glow.addColorStop(0, "rgba(217,184,111,.18)"); glow.addColorStop(1, "rgba(217,184,111,0)"); ctx.fillStyle = glow; ctx.fillRect(0, 0, 1080, 1350);
    ctx.strokeStyle = "rgba(217,184,111,.5)"; ctx.lineWidth = 2; ctx.strokeRect(48, 48, 984, 1254);
    ctx.fillStyle = "#d9b86f"; ctx.font = "600 32px Arial"; ctx.fillText("RERAISE", 92, 130);
    ctx.fillStyle = "#f6f1e4"; ctx.font = "500 70px Georgia"; ctx.fillText("ТВОЙ ГОД", 92, 262); ctx.fillText("ЗА СТОЛОМ", 92, 342);
    ctx.fillStyle = "#d9b86f"; ctx.font = "700 154px Georgia"; ctx.fillText(String(data.wins), 90, 588);
    ctx.fillStyle = "#f6f1e4"; ctx.font = "36px Arial"; ctx.fillText(`${data.wins} ${winWord(data.wins)}`, 102, 648);
    ctx.fillStyle = "rgba(246,241,228,.8)"; ctx.font = "31px Arial"; ctx.fillText(`${data.tournaments} ${tournamentWord(data.tournaments)}  ·  ${data.topThree} раза в тройке`, 92, 738);
    const badges = earnedTrophies.slice(0, 3);
    for (let position = 0; position < badges.length; position += 1) {
      const trophy = badges[position];
      try {
        const image = await loadCanvasImage(trophy.image);
        ctx.drawImage(image, 92 + position * 112, 802, 88, 88);
      } catch { /* Missing optional trophy art does not break card export. */ }
    }
    ctx.save(); ctx.beginPath(); ctx.arc(135, 1050, 46, 0, Math.PI * 2); ctx.fillStyle = "#20382b"; ctx.fill(); ctx.strokeStyle = "#d9b86f"; ctx.lineWidth = 2; ctx.stroke();
    let hasImage = false;
    if (data.player.avatarUrl) {
      try { const avatar = await loadCanvasImage(data.player.avatarUrl); ctx.clip(); ctx.drawImage(avatar, 89, 1004, 92, 92); hasImage = true; } catch { hasImage = false; }
    }
    if (!hasImage) { ctx.fillStyle = "#d9b86f"; ctx.font = "36px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(data.player.displayName.slice(0, 1).toLocaleUpperCase("ru-RU"), 135, 1050); }
    ctx.restore(); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#f6f1e4"; ctx.font = "44px Arial"; ctx.fillText(data.player.displayName.slice(0, 22), 210, 1045, 770);
    ctx.fillStyle = "rgba(246,241,228,.7)"; ctx.font = "25px Arial"; ctx.fillText(data.player.username ? `@${data.player.username}` : "История клуба · 2026", 210, 1090);
    ctx.fillStyle = "#d9b86f"; ctx.font = "28px Arial"; ctx.fillText("RERAISE", 92, 1207); ctx.fillStyle = "rgba(246,241,228,.75)"; ctx.font = "24px Arial"; ctx.fillText("re-raise.ru", 92, 1244); ctx.fillText("2026", 895, 1222);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")); if (!blob) return;
    const file = new File([blob], "reraise-wrapped-2026.png", { type: "image/png" });
    try { if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: "Мой год в РЕРЕЙЗ" }); else downloadBlob(blob, file.name); }
    catch (reason) { if ((reason as DOMException)?.name !== "AbortError") downloadBlob(blob, file.name); }
  };

  if (loading) return <div className="wrapped-shell grid place-items-center"><div className="text-center"><div className="wrapped-spinner mx-auto"/><p className="mt-5 text-sm text-white/60">Собираем твою историю…</p></div></div>;
  if (error || !data || !story) return <main className="wrapped-shell grid place-items-center px-7 text-center"><div><p className="text-lg">{error || "История не найдена"}</p><Link className="mt-7 inline-block rounded-full border border-white/20 px-5 py-3" href="/">На главную</Link></div></main>;

  const comparison = story.id === "club" ? data.comparisons.find((item) => item.key === story.comparisonKey) : undefined;
  const linkStop = (event: React.MouseEvent) => event.stopPropagation();
  const isInteractiveTarget = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest("a,button,select,[role=dialog],input"));
  const visibleBest = expanded ? data.bestResults : data.bestResults.slice(0, 3);
  const winningFormats = data.formatActivity.filter((item) => item.wins > 0);
  const visibleWins = expanded ? winningFormats : winningFormats.slice(0, 4);
  const visibleAchievements = expanded ? data.achievements : data.achievements.slice(0, 4);

  return <main className="wrapped-shell wrapped-grain" onClick={(event) => { if (isInteractiveTarget(event.target)) return; const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX - rect.left < rect.width * .28) previous(); else next(); }} onTouchStart={(event) => { startX.current = isInteractiveTarget(event.target) ? null : event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => { if (startX.current === null) return; const delta = event.changedTouches[0]!.clientX - startX.current; if (Math.abs(delta) > 48) { if (delta < 0) next(); else previous(); } startX.current = null; }}>
    <div className="wrapped-progress" aria-label={`История ${index + 1} из ${stories.length}`}>{stories.map((item, position) => <button key={item.id} aria-label={`История ${position + 1}: ${item.eyebrow}`} aria-current={position === index ? "step" : undefined} onClick={(event) => { event.stopPropagation(); goTo(position); }}><span className={position <= index ? "is-filled" : ""}/></button>)}</div>
    <button className="wrapped-close" onClick={(event) => { event.stopPropagation(); close(); }} aria-label="Закрыть историю"><span aria-hidden="true">×</span></button>
    {previewProfiles.length > 0 && <label className="wrapped-preview-label">СИНТЕТИЧЕСКИЙ ПРОФИЛЬ<select aria-label="Синтетический профиль" value={data.player.id} onClick={linkStop} onChange={(event) => { const selected = previewProfiles.find((item) => item.player.id === event.target.value); if (selected) setProfile(selected); }}>{previewProfiles.map((item) => <option key={item.player.id} value={item.player.id}>{item.player.displayName} · {item.tournaments} турн.</option>)}</select></label>}
    <section key={story.id} className={`wrapped-story wrapped-${story.id}`} aria-live="polite">
      <div className="wrapped-light wrapped-light-one"/><div className="wrapped-light wrapped-light-two"/>
      <div className="wrapped-content">
        <p className="wrapped-eyebrow"><span className="wrapped-eyebrow-mark"/> {story.eyebrow}</p>
        <h1 className="wrapped-title">{story.title}</h1>
        {story.id === "intro" && <div className="wrapped-intro-art" aria-hidden="true"><div className="wrapped-intro-ring wrapped-intro-ring-one"/><div className="wrapped-intro-ring wrapped-intro-ring-two"/><div className="wrapped-intro-spark">✦</div></div>}
        {story.id === "first" && data.firstTournamentDetails && <FirstTournamentCard result={data.firstTournamentDetails} visual={tournamentVisuals[data.firstTournamentDetails.formatType]?.assetUrl} onClick={linkStop}/>}
        {story.id === "scale" && <MetricHero value={story.value ?? ""} label={story.body ?? ""} variant="stack"/>}
        {story.id === "wins" && <WinsCollection wins={visibleWins} allCount={winningFormats.length} totalWins={data.wins} expanded={expanded} onExpand={(event) => { event.stopPropagation(); setExpanded(true); }} onLinkClick={linkStop} playerId={data.player.id}/ >}
        {story.id === "best" && <ResultsCollection results={visibleBest} total={data.bestResults.length} expanded={expanded} visuals={tournamentVisuals} onExpand={(event) => { event.stopPropagation(); setExpanded(true); }} onClick={linkStop}/>}
        {story.id === "top3" && <MetricHero value={story.value ?? ""} label={story.body ?? ""} variant="podium"/>}
        {(story.id === "favorite" || story.id === "strongest") && <FormatHero type={story.id === "favorite" ? data.favoriteFormat?.name : data.strongestFormat?.name} label={story.body ?? ""} count={story.value ?? ""} formatActivity={data.formatActivity} visuals={tournamentVisuals}/>}
        {story.id === "formats" && <FormatGrid formats={data.formatActivity} visuals={tournamentVisuals} playerId={data.player.id} expanded={expanded} onExpand={(event) => { event.stopPropagation(); setExpanded(true); }} onClick={linkStop}/>}
        {story.id === "month" && <ActivityChart activity={data.activityByMonth} active={data.mostActiveMonth?.name ?? ""}/>}
        {story.id === "club" && <div className="wrapped-comparison"><p>{story.body}</p><button className="wrapped-text-button" onClick={(event) => { event.stopPropagation(); setComparisonOpen(true); }}>Как мы сравнивали <span aria-hidden="true">ⓘ</span></button>{comparison && <span className="wrapped-comparison-line" aria-hidden="true">{comparison.title}</span>}</div>}
        {story.id === "achievements" && <AchievementCollection achievements={visibleAchievements} total={data.achievements.length} expanded={expanded} configs={achievementVisuals} onExpand={(event) => { event.stopPropagation(); setExpanded(true); }} onSelect={(achievement, event) => { event.stopPropagation(); setSelectedAchievement(achievement); }} />}
        {story.id === "outro" && <FinalCard data={data} earnedTrophies={earnedTrophies} onShare={(event) => { event.stopPropagation(); void share(); }} onReplay={(event) => { event.stopPropagation(); goTo(0); }}/>}
        {(story.id === "welcome" || story.id === "invite") && <div className="wrapped-welcome-art" aria-hidden="true"><div className="wrapped-welcome-chip">RERAISE · 2027</div><div className="wrapped-welcome-orbit"/><div className="wrapped-welcome-star">✦</div></div>}
        {story.body && !["first", "scale", "wins", "best", "top3", "favorite", "strongest", "formats", "month", "club", "achievements", "outro", "welcome", "invite"].includes(story.id) && <p className="wrapped-copy">{story.body}</p>}
        {story.value && ["welcome", "invite"].includes(story.id) && <p className="wrapped-value wrapped-value-words">{story.value}</p>}
        {story.body && ["welcome", "invite"].includes(story.id) && <p className="wrapped-copy">{story.body}</p>}
        <p className="wrapped-brand">RERAISE <span>·</span> 2026</p>
      </div>
    </section>
    {selectedAchievement && <AchievementDialog achievement={selectedAchievement} configs={achievementVisuals} onClose={(event) => { event.stopPropagation(); setSelectedAchievement(null); }}/ >}
    {comparisonOpen && <ComparisonDialog onClose={(event) => { event.stopPropagation(); setComparisonOpen(false); }}/ >}
    <div className="wrapped-hint" aria-hidden="true">{index + 1 < stories.length ? "НАЖМИ, ЧТОБЫ ПРОДОЛЖИТЬ" : "ТВОЯ ИСТОРИЯ · RERAISE.RU"}</div>
  </main>;
}

function FirstTournamentCard({ result, visual, onClick }: { result: AnnualTournamentHighlight; visual?: string; onClick: (event: React.MouseEvent) => void }) {
  return <Link href={tournamentHref(result)} onClick={onClick} className="wrapped-first-card">
    <div className="wrapped-first-art"><Artwork src={visual ?? formatArt(result.formatType) ?? undefined} fallbackSrc={formatArt(result.formatType) ?? undefined} alt={`Афиша формата ${result.formatName}`}/><span>{result.formatName}</span></div>
    <div className="wrapped-first-copy"><span className="wrapped-card-date">{result.date}</span><strong>{result.title}</strong><span>{resultLabel(result.place)}</span><span className="wrapped-card-cta">Открыть турнир <b aria-hidden="true">↗</b></span></div>
  </Link>;
}

function ResultsCollection({ results, total, expanded, visuals, onExpand, onClick }: { results: AnnualTournamentHighlight[]; total: number; expanded: boolean; visuals: Record<string, TournamentVisualConfig>; onExpand: (event: React.MouseEvent) => void; onClick: (event: React.MouseEvent) => void }) {
  return <div className="wrapped-result-list">{results.map((result) => <Link key={result.tournamentId} href={tournamentHref(result)} onClick={onClick} className="wrapped-result-card">
    <Artwork src={visuals[result.formatType]?.assetUrl ?? DEFAULT_TOURNAMENT_VISUALS[result.formatType as keyof typeof DEFAULT_TOURNAMENT_VISUALS]} fallbackSrc={formatArt(result.formatType) ?? undefined} alt={`Афиша формата ${result.formatName}`}/>
    <span className="wrapped-place">{result.place === 1 ? "01" : String(result.place).padStart(2, "0")}</span>
    <span className="wrapped-result-copy"><strong>{result.title}</strong><small>{result.date} · {result.formatName}</small><b>{resultLabel(result.place)} <span aria-hidden="true">↗</span></b></span>
  </Link>)}
  {!expanded && total > results.length && <button className="wrapped-expand" onClick={onExpand}>Показать ещё {total - results.length} результата</button>}</div>;
}

function WinsCollection({ wins, allCount, totalWins, expanded, onExpand, onLinkClick, playerId }: { wins: WrappedData["formatActivity"]; allCount: number; totalWins: number; expanded: boolean; onExpand: (event: React.MouseEvent) => void; onLinkClick: (event: React.MouseEvent) => void; playerId: string }) {
  return <><p className="wrapped-win-total"><strong>{totalWins}</strong> {winWord(totalWins)} · результаты по каждому формату</p><div className="wrapped-win-grid">{wins.map((format) => <FormatWinCard key={format.type} format={format} playerId={playerId} onClick={onLinkClick}/>)}
    {!expanded && allCount > wins.length && <button className="wrapped-expand wrapped-expand-wide" onClick={onExpand}>И ещё {allCount - wins.length} {formatWord(allCount - wins.length)}</button>}
  </div></>;
}

function FormatWinCard({ format, playerId, onClick }: { format: WrappedData["formatActivity"][number]; playerId: string; onClick: (event: React.MouseEvent) => void }) {
  const content = <><span className="wrapped-format-medal"><img src={formatArt(format.type) ?? ""} alt=""/></span><strong>{format.name}</strong><b>{format.wins} {winWord(format.wins)}</b><small>{format.played} {tournamentWord(format.played)}</small></>;
  return format.slug ? <Link className="wrapped-win-card" href={`/players/${encodeURIComponent(playerId)}/trophies/${format.slug}`} onClick={onClick}>{content}<span className="wrapped-card-arrow" aria-hidden="true">↗</span></Link> : <div className="wrapped-win-card">{content}</div>;
}

function FormatGrid({ formats, visuals, playerId, expanded, onExpand, onClick }: { formats: WrappedData["formatActivity"]; visuals: Record<string, TournamentVisualConfig>; playerId: string; expanded: boolean; onExpand: (event: React.MouseEvent) => void; onClick: (event: React.MouseEvent) => void }) {
  const visible = expanded ? formats : formats.slice(0, 4);
  return <div className="wrapped-format-grid">{visible.map((format) => {
    const art = visuals[format.type]?.assetUrl ?? DEFAULT_TOURNAMENT_VISUALS[format.type as keyof typeof DEFAULT_TOURNAMENT_VISUALS];
    const content = <><Artwork src={art} fallbackSrc={formatArt(format.type) ?? undefined} alt=""/><span className="wrapped-format-name">{format.name}</span><span className="wrapped-format-count">{format.played} {tournamentWord(format.played)}</span><span className="wrapped-format-wins">{format.wins > 0 ? `${format.wins} ${winWord(format.wins)}` : "Без побед в этом формате"}</span></>;
    return format.slug ? <Link key={format.type} href={`/players/${encodeURIComponent(playerId)}/trophies/${format.slug}`} onClick={onClick} className="wrapped-format-tile">{content}</Link> : <div key={format.type} className="wrapped-format-tile">{content}</div>;
  })}{!expanded && formats.length > visible.length && <button className="wrapped-expand wrapped-expand-wide" onClick={onExpand}>Показать ещё {formats.length - visible.length} {formatWord(formats.length - visible.length)}</button>}</div>;
}

function FormatHero({ type, label, count, formatActivity, visuals }: { type?: string; label: string; count: string; formatActivity: WrappedData["formatActivity"]; visuals: Record<string, TournamentVisualConfig> }) {
  const format = formatActivity.find((item) => item.name === type);
  const src = format ? visuals[format.type]?.assetUrl ?? DEFAULT_TOURNAMENT_VISUALS[format.type as keyof typeof DEFAULT_TOURNAMENT_VISUALS] : undefined;
  return <div className="wrapped-format-hero"><div className="wrapped-format-hero-art">{src && <Artwork src={src} fallbackSrc={format ? formatArt(format.type) ?? undefined : undefined} alt={`Афиша формата ${type ?? ""}`}/>}<span className="wrapped-format-orbit"/></div><div className="wrapped-format-hero-stat"><strong>{count}</strong><span>{type}</span><small>{label}</small></div></div>;
}

function ActivityChart({ activity, active }: { activity: WrappedData["activityByMonth"]; active: string }) {
  const max = Math.max(1, ...activity.map((item) => item.count));
  const names = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
  return <div className="wrapped-activity-chart" role="img" aria-label={`Турниры по месяцам. Больше всего в ${active}.`}><div className="wrapped-chart-bars">{activity.map((item, index) => <div className={`wrapped-chart-column ${item.name === active ? "is-active" : ""}`} key={item.name} title={`${item.name}: ${item.count} ${tournamentWord(item.count)}`}><span className="wrapped-chart-value">{item.count || ""}</span><span className="wrapped-chart-track"><i style={{ height: `${Math.max(item.count ? 8 : 2, item.count / max * 100)}%` }}/></span><small>{names[index]}</small></div>)}</div><p className="wrapped-chart-caption">Каждый стол оставил свой след</p></div>;
}

function AchievementCollection({ achievements, total, expanded, configs, onExpand, onSelect }: { achievements: WrappedData["achievements"]; total: number; expanded: boolean; configs: Record<string, AchievementVisualConfig>; onExpand: (event: React.MouseEvent) => void; onSelect: (achievement: WrappedData["achievements"][number], event: React.MouseEvent) => void }) {
  return <div className="wrapped-achievement-grid">{achievements.map((achievement) => <button key={achievement.code} className="wrapped-achievement-card" onClick={(event) => onSelect(achievement, event)} aria-label={`Открыть описание: ${achievement.name}`}><AchievementImage achievement={achievement} configs={configs}/><strong>{achievement.name}</strong><small>{achievement.completedAt ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long" }).format(new Date(achievement.completedAt)) : "2026"}</small></button>)}
    {!expanded && total > achievements.length && <button className="wrapped-expand wrapped-expand-wide" onClick={onExpand}>И ещё {total - achievements.length} {achievementWord(total - achievements.length)}</button>}
  </div>;
}

function AchievementImage({ achievement, configs }: { achievement: WrappedData["achievements"][number]; configs: Record<string, AchievementVisualConfig> }) {
  if (!achievement.visualKey) return <span className="wrapped-achievement-empty" aria-hidden="true">✦</span>;
  return <AchievementVisual visualKey={achievement.visualKey} tier={achievement.tier} configs={configs} className="wrapped-achievement-art" assetVariant="medium"/>;
}

function AchievementDialog({ achievement, configs, onClose }: { achievement: WrappedData["achievements"][number]; configs: Record<string, AchievementVisualConfig>; onClose: (event: React.MouseEvent) => void }) {
  return <div className="wrapped-dialog-backdrop" onClick={onClose} onTouchStart={(event) => event.stopPropagation()}><section className="wrapped-dialog" role="dialog" aria-modal="true" aria-label={achievement.name} onClick={(event) => event.stopPropagation()}><button className="wrapped-dialog-close" onClick={onClose} aria-label="Закрыть описание">×</button><AchievementImage achievement={achievement} configs={configs}/><p className="wrapped-eyebrow">ДОСТИЖЕНИЕ</p><h2>{achievement.name}</h2><p>{achievement.description}</p><small>{achievement.completedAt ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric" }).format(new Date(achievement.completedAt)) : "2026"}</small></section></div>;
}

function ComparisonDialog({ onClose }: { onClose: (event: React.MouseEvent) => void }) {
  return <div className="wrapped-dialog-backdrop" onClick={onClose} onTouchStart={(event) => event.stopPropagation()}><section className="wrapped-dialog wrapped-comparison-dialog" role="dialog" aria-modal="true" aria-label="Как мы сравнивали игроков" onClick={(event) => event.stopPropagation()}><button className="wrapped-dialog-close" onClick={onClose} aria-label="Закрыть пояснение">×</button><p className="wrapped-eyebrow">КОРОТКО О СРАВНЕНИИ</p><h2>С кем мы сравнивали</h2><p>Только с игроками, сыгравшими не меньше пяти турниров за год. Для результата нужно как минимум десять человек в группе.</p><p>Если результаты совпали, место делится пополам. Поэтому эта история говорит о твоём месте в группе, а не о точной доле игроков, которых ты обошёл.</p></section></div>;
}

function MetricHero({ value, label, variant }: { value: string; label: string; variant: "stack" | "podium" }) {
  return <div className={`wrapped-metric-hero wrapped-metric-${variant}`}><div className="wrapped-metric-orbit" aria-hidden="true"><i/><i/><i/></div><strong className="wrapped-count">{value}</strong><p>{label}</p></div>;
}

function FinalCard({ data, earnedTrophies, onShare, onReplay }: { data: WrappedData; earnedTrophies: WrappedTrophy[]; onShare: (event: React.MouseEvent) => void; onReplay: (event: React.MouseEvent) => void }) {
  return <div className="wrapped-final-card"><div className="wrapped-final-header"><span className="wrapped-final-wordmark">RERAISE</span><span>2026</span></div><div className="wrapped-final-main"><div className="wrapped-final-avatar">{data.player.avatarUrl ? <img src={data.player.avatarUrl} alt=""/> : <span>{data.player.displayName.slice(0, 1)}</span>}</div><div><h2>{data.player.displayName}</h2>{data.player.username && <p>@{data.player.username}</p>}</div></div><div className="wrapped-final-stats"><div><strong>{data.tournaments}</strong><span>{tournamentWord(data.tournaments)}</span></div><div><strong>{data.wins}</strong><span>{winWord(data.wins)}</span></div><div><strong>{data.topThree}</strong><span>раз в тройке</span></div></div>{earnedTrophies.length > 0 && <div className="wrapped-final-trophies"><p>ТВОЯ КОЛЛЕКЦИЯ ФОРМАТОВ</p>{earnedTrophies.slice(0, 4).map((trophy) => <img key={trophy.slug} src={trophy.image} alt={`${trophy.name}, ${trophy.count} побед`} title={`${trophy.name} · ${trophy.count} побед`}/>)}</div>}<div className="wrapped-final-footer"><span>re-raise.ru</span><span>ТВОЯ ИСТОРИЯ · RERAISE</span></div><div className="wrapped-card-actions"><button onClick={onShare}>Сохранить карточку</button><button className="wrapped-replay" onClick={onReplay}>↺ Повторить историю</button></div></div>;
}

function Artwork({ src, alt, fallbackSrc }: { src?: string; alt: string; fallbackSrc?: string }) {
  if (!src) return <span className="wrapped-art-placeholder" aria-hidden="true"/>;
  // Existing artwork configs can contain an administrator-uploaded URL, so this is deliberately not next/image.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" onError={(event) => { if (fallbackSrc && event.currentTarget.src !== new URL(fallbackSrc, window.location.origin).href) event.currentTarget.src = fallbackSrc; }}/ >;
}

function loadCanvasImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image(); image.crossOrigin = "anonymous"; image.onload = () => resolve(image); image.onerror = () => reject(new Error("image unavailable")); image.src = src;
  });
}
function downloadBlob(blob: Blob, fileName: string) {
  const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = fileName; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 500);
}
