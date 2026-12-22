import Link from "next/link";
import { WrappedStories, type WrappedData } from "@/components/wrapped/wrapped-stories";
import { ACHIEVEMENTS_CATALOG, ACHIEVEMENT_FAMILIES, type AchievementDefinition } from "@/config/achievements";
import { TOURNAMENT_TROPHY_FORMATS } from "@/features/tournament-trophies";
import { isWrappedOwnerPreviewAvailable, isWrappedPubliclyAvailable } from "@/lib/wrapped-campaign";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Итоги года 2026 · РЕРЕЙЗ" };

const demoFormats = new Map(TOURNAMENT_TROPHY_FORMATS.map((format) => [format.type, format]));
const emptyMonths = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"].map((name) => ({ name, count: 0 }));
function demoAchievement(code: string, date: string) {
  const definition = (ACHIEVEMENTS_CATALOG as readonly AchievementDefinition[]).find((item) => item.code === code);
  return definition ? { code, name: definition.name, description: definition.description, visualKey: definition.visualKey ?? (definition.family ? ACHIEVEMENT_FAMILIES[definition.family].visualKey : null), tier: definition.tier ?? null, completedAt: `2026-${date}T12:00:00.000Z` } : null;
}
function demoFormatsFor(rows: Array<[string, number, number]>) {
  return rows.map(([type, played, wins]) => {
    const format = demoFormats.get(type as never);
    return { type, slug: format?.slug ?? null, name: format?.name ?? "Финал квалификации", played, wins };
  });
}
function demoResult(tournamentId: string, title: string, date: string, place: number, formatType: string) {
  const formatName = demoFormats.get(formatType as never)?.name ?? "Финал квалификации";
  return { tournamentId, title, date, place, formatType, formatName };
}
function demoProfile(overrides: Partial<WrappedData> & Pick<WrappedData, "player" | "hasHistory">): WrappedData {
  const { player, hasHistory, ...rest } = overrides;
  return {
    player, hasHistory,
    tournaments: 0, wins: 0, topThree: 0, winRate: null, ratingPoints: 0,
    firstTournament: null, firstTournamentDetails: null, favoriteFormat: null, strongestFormat: null,
    formatsPlayed: 0, formatsWon: 0, mostActiveMonth: null, formatWins: [], formatActivity: [], activityByMonth: emptyMonths,
    achievements: [], recognition: null, bestResults: [], previewTrophies: [],
    ...rest,
  };
}

const demoPlayers: WrappedData[] = [
  demoProfile({
    player: { id: "demo-ace", displayName: "Александр Волков", username: "ace_reraise", avatarUrl: null }, hasHistory: true,
    tournaments: 42, wins: 9, topThree: 16, winRate: 21, ratingPoints: 1468, firstTournament: "12 января",
    firstTournamentDetails: demoResult("demo-tournament-first", "Зимний клубный вечер", "12 января", 7, "classic"),
    favoriteFormat: { name: "Классический", count: 15 }, strongestFormat: { name: "Феникс", wins: 2, played: 5, rate: 40 },
    formatsPlayed: 7, formatsWon: 5, mostActiveMonth: { name: "июле", count: 7 },
    formatActivity: demoFormatsFor([["classic", 15, 3], ["bomb_pot", 8, 2], ["phoenix", 5, 2], ["deep_stack", 6, 1], ["bounty", 3, 1], ["free_roll", 2, 0], ["omaha_holdem_mix", 3, 0]]),
    formatWins: [{ format: "Классический", count: 3 }, { format: "Бомб-пот", count: 2 }, { format: "Феникс", count: 2 }, { format: "Глубокий стек", count: 1 }, { format: "Баунти", count: 1 }],
    activityByMonth: [3, 4, 2, 5, 4, 2, 7, 3, 4, 2, 3, 3].map((count, i) => ({ name: emptyMonths[i]!.name, count })),
    bestResults: [demoResult("demo-tournament-1", "Бомб-пот · Субботний турнир", "17 августа", 1, "bomb_pot"), demoResult("demo-tournament-2", "Классика · Клубный вечер", "9 июня", 1, "classic"), demoResult("demo-tournament-3", "Phoenix Night", "22 марта", 1, "phoenix"), demoResult("demo-tournament-4", "Битва за стек", "4 февраля", 2, "deep_stack"), demoResult("demo-tournament-5", "Баунти · Финальный стол", "19 июля", 2, "bounty"), demoResult("demo-tournament-6", "Пятничная классика", "8 ноября", 2, "classic"), demoResult("demo-tournament-7", "Феникс · Большой вечер", "28 сентября", 3, "phoenix"), demoResult("demo-tournament-8", "Бомб-пот · Осенний кубок", "5 октября", 3, "bomb_pot")],
    achievements: [demoAchievement("first_tournament", "01-12"), demoAchievement("ten_tournaments", "03-20"), demoAchievement("first_win", "04-06"), demoAchievement("headhunter", "05-18"), demoAchievement("first_itm", "06-09"), demoAchievement("royal_flush", "07-22"), demoAchievement("number_one", "08-17"), demoAchievement("tournament_streak_gold", "09-28")].filter((item): item is NonNullable<typeof item> => Boolean(item)),
    recognition: { metric: "wins", title: "В числе лучших", value: "ТОП-5", body: "Делишь 4-е место: 5 побед за год. Вместе с тобой — ещё одним игроком.", rank: 4, tiedPlayers: 2, count: 5 },
    previewTrophies: [{ slug: "classic", name: "Классический", image: "/trophies/formats/classic.png", count: 6 }, { slug: "bomb-pot", name: "Бомб-пот", image: "/trophies/formats/bomb-pot.png", count: 4 }, { slug: "phoenix", name: "Феникс", image: "/trophies/formats/phoenix.png", count: 3 }],
  }),
  demoProfile({
    player: { id: "demo-tie", displayName: "Екатерина Миронова", username: "katya_cards", avatarUrl: null }, hasHistory: true,
    tournaments: 31, wins: 7, topThree: 13, winRate: 23, formatsPlayed: 5, formatsWon: 4,
    favoriteFormat: { name: "Феникс", count: 9 }, mostActiveMonth: { name: "октябре", count: 5 },
    formatActivity: demoFormatsFor([["phoenix", 9, 3], ["classic", 7, 2], ["bomb_pot", 6, 1], ["deep_stack", 5, 1], ["bounty", 4, 0]]),
    activityByMonth: [2, 1, 3, 2, 4, 1, 2, 3, 2, 5, 3, 3].map((count, i) => ({ name: emptyMonths[i]!.name, count })),
    recognition: { metric: "wins", title: "В числе лидеров", value: "ТОП-3", body: "Делишь первое место: 7 побед за год. Вместе с тобой — ещё одним игроком.", rank: 1, tiedPlayers: 2, count: 7 },
  }),
  demoProfile({
    player: { id: "demo-new", displayName: "Мария Петрова", username: "masha_cards", avatarUrl: null }, hasHistory: true,
    tournaments: 1, topThree: 1, winRate: 0, firstTournament: "8 декабря", firstTournamentDetails: demoResult("demo-tournament-new", "Вечерний фриролл", "8 декабря", 3, "free_roll"), recognition: null,
    favoriteFormat: { name: "Фриролл", count: 1 }, mostActiveMonth: { name: "декабре", count: 1 },
    formatActivity: demoFormatsFor([["free_roll", 1, 0]]), activityByMonth: emptyMonths.map((item, index) => ({ ...item, count: index === 11 ? 1 : 0 })),
    bestResults: [demoResult("demo-tournament-new", "Вечерний фриролл", "8 декабря", 3, "free_roll")],
  }),
  demoProfile({
    player: { id: "demo-no-wins", displayName: "Илья Смирнов", username: "ilya_tables", avatarUrl: null }, hasHistory: true,
    tournaments: 8, topThree: 2, winRate: 0, firstTournament: "14 февраля", firstTournamentDetails: demoResult("demo-no-win-first", "Клубный старт", "14 февраля", 5, "classic"),
    favoriteFormat: { name: "Классический", count: 4 }, formatsPlayed: 3, formatsWon: 0, mostActiveMonth: { name: "апреле", count: 3 },
    formatActivity: demoFormatsFor([["classic", 4, 0], ["bounty", 2, 0], ["free_roll", 2, 0]]), activityByMonth: emptyMonths.map((item, index) => ({ ...item, count: [1, 1, 0, 3, 1, 0, 0, 1, 0, 0, 0, 0][index]! })),
    bestResults: [demoResult("demo-no-win-best", "Пятничный стол", "14 апреля", 2, "classic")],
  }),
  demoProfile({
    player: { id: "demo-winner", displayName: "Тимур Орлов", username: "tim_orlov", avatarUrl: null }, hasHistory: true,
    tournaments: 25, wins: 15, topThree: 20, winRate: 60, firstTournament: "6 января", firstTournamentDetails: demoResult("demo-winner-first", "Ночной турнир", "6 января", 1, "phoenix"),
    favoriteFormat: { name: "Феникс", count: 8 }, strongestFormat: { name: "Бомб-пот", wins: 5, played: 6, rate: 83 }, formatsPlayed: 5, formatsWon: 4,
    formatActivity: demoFormatsFor([["phoenix", 8, 5], ["bomb_pot", 6, 5], ["classic", 5, 2], ["bounty", 3, 2], ["deep_stack", 3, 1]]),
    formatWins: [{ format: "Феникс", count: 5 }, { format: "Бомб-пот", count: 5 }, { format: "Классический", count: 2 }, { format: "Баунти", count: 2 }, { format: "Глубокий стек", count: 1 }],
    mostActiveMonth: { name: "июне", count: 5 }, activityByMonth: [2, 1, 2, 2, 1, 5, 3, 1, 3, 1, 2, 2].map((count, i) => ({ name: emptyMonths[i]!.name, count })),
    bestResults: [demoResult("demo-winner-1", "Phoenix Main Event", "21 июня", 1, "phoenix"), demoResult("demo-winner-2", "Бомб-пот · Большой банк", "2 августа", 1, "bomb_pot"), demoResult("demo-winner-3", "Классика · Финал", "10 мая", 1, "classic"), demoResult("demo-winner-4", "Баунти-вечер", "12 сентября", 2, "bounty")],
    achievements: [demoAchievement("first_win", "01-06"), demoAchievement("number_one", "03-12"), demoAchievement("royal_flush", "06-21")].filter((item): item is NonNullable<typeof item> => Boolean(item)),
    recognition: { metric: "wins", title: "Настоящий чемпион", value: "№1", body: "Единоличное первое место: 15 побед за год.", rank: 1, tiedPlayers: 1, count: 15 },
  }),
  demoProfile({
    player: { id: "demo-collector", displayName: "Анна Соколова", username: "anna_s", avatarUrl: null }, hasHistory: true,
    tournaments: 30, wins: 6, topThree: 12, winRate: 20, firstTournament: "3 января", firstTournamentDetails: demoResult("demo-collector-first", "Классика · Первый вечер", "3 января", 8, "classic"),
    favoriteFormat: { name: "Классический", count: 11 }, strongestFormat: { name: "Феникс", wins: 2, played: 4, rate: 50 }, formatsPlayed: 6, formatsWon: 4,
    formatActivity: demoFormatsFor([["classic", 11, 2], ["phoenix", 4, 2], ["bomb_pot", 4, 1], ["free_roll", 4, 1], ["bounty", 4, 0], ["deep_stack", 3, 0]]),
    formatWins: [{ format: "Классический", count: 2 }, { format: "Феникс", count: 2 }, { format: "Бомб-пот", count: 1 }, { format: "Фриролл", count: 1 }],
    mostActiveMonth: { name: "октябре", count: 5 }, activityByMonth: [3, 2, 4, 1, 2, 2, 1, 2, 1, 5, 3, 4].map((count, i) => ({ name: emptyMonths[i]!.name, count })),
    bestResults: [demoResult("demo-collector-1", "Турнир друзей", "18 октября", 1, "classic"), demoResult("demo-collector-2", "Феникс · Субботний стол", "9 июня", 1, "phoenix"), demoResult("demo-collector-3", "Бомб-пот · Клубный кубок", "5 апреля", 2, "bomb_pot")],
    achievements: ["first_tournament", "ten_tournaments", "first_win", "first_itm", "ten_itm", "first_referral", "five_referrals", "tournament_streak_bronze", "tournament_streak_silver", "headhunter", "marco_reus", "number_one"].map((code, index) => demoAchievement(code, `${String(index + 1).padStart(2, "0")}-15`)).filter((item): item is NonNullable<typeof item> => Boolean(item)),
  }),
  demoProfile({ player: { id: "demo-empty", displayName: "Денис Климов", username: "denis_deal", avatarUrl: null }, hasHistory: false }),
];

export default async function Wrapped2026Page({ searchParams }: { searchParams: Promise<{ preview?: string; profile?: string; slide?: string }> }) {
  const { preview, profile, slide } = await searchParams;
  if (preview === "owner" && isWrappedOwnerPreviewAvailable()) {
    const active = demoPlayers.find((item) => item.player.id === profile) ?? demoPlayers[0]!;
    return <WrappedStories initialPreview={active} previewProfiles={demoPlayers} initialFinal={slide === "final"}/>;
  }
  if (!isWrappedPubliclyAvailable()) return <WrappedUnavailable/>;
  return <WrappedStories/>;
}

function WrappedUnavailable() {
  return <main className="min-h-screen bg-[#071410] px-7 pt-24 text-[#f3eddd]"><p className="text-[11px] uppercase tracking-[.34em] text-[#c8a960]">РЕРЕЙЗ · 2026</p><h1 className="mt-8 max-w-sm font-serif text-5xl leading-[1.05]">Итоги года 2026</h1><p className="mt-5 max-w-xs text-sm leading-6 text-white/60">История откроется 22 декабря. Возвращайся за своими итогами.</p><Link className="mt-10 inline-flex rounded-full border border-white/15 px-5 py-3 text-sm" href="/">На главную</Link></main>;
}
