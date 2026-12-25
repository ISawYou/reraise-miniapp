import { and, eq, gte, lt, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ACHIEVEMENTS_CATALOG, ACHIEVEMENT_FAMILIES, type AchievementDefinition } from "@/config/achievements";
import type { AchievementTierLevel, AchievementVisualKey } from "@/config/achievements";
import { TOURNAMENT_TROPHY_FORMATS } from "@/features/tournament-trophies";

export const WRAPPED_YEAR = 2026;
export const WRAPPED_TIME_ZONE = "Europe/Moscow";
const START = new Date("2025-12-31T21:00:00.000Z");
const END = new Date("2026-12-31T21:00:00.000Z");
const MIN_RECOGNITION_SAMPLE = 5;
const MIN_RECOGNITION_COHORT = 11;
export const WRAPPED_YEAR_START = START;
export const WRAPPED_YEAR_END = END;

export type AnnualResult = {
  tournamentId: string;
  title: string;
  startAt: Date;
  format: string;
  place: number;
  ratingPoints: number;
  knockouts: number;
  playerId: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
};

export type AnnualPlayerStatistics = {
  year: 2026;
  player: { id: string; displayName: string; username: string | null; avatarUrl: string | null };
  asOf: string;
  hasHistory: boolean;
  tournaments: number;
  wins: number;
  topThree: number;
  finalTables: null;
  finalTableRate: null;
  winRate: number | null;
  knockouts: number | null;
  ratingPoints: number;
  firstTournament: string | null;
  firstTournamentDetails: AnnualTournamentHighlight | null;
  bestResults: AnnualTournamentHighlight[];
  favoriteFormat: { name: string; count: number } | null;
  strongestFormat: { name: string; wins: number; played: number; rate: number } | null;
  formatsPlayed: number;
  formatsWon: number;
  mostActiveMonth: { name: string; count: number } | null;
  formatWins: Array<{ format: string; count: number }>;
  formatActivity: Array<{ type: string; slug: string | null; name: string; played: number; wins: number }>;
  activityByMonth: Array<{ name: string; count: number }>;
  achievements: Array<{ code: string; name: string; description: string; visualKey: AchievementVisualKey | null; tier: AchievementTierLevel | null; completedAt: string }>;
  recognition: AnnualRecognition | null;
  catalog: string[];
  methodology: string[];
};

export type AnnualRecognition = {
  metric: "wins" | "deep-stack-wins" | "podiums" | "formats-won" | "tournaments";
  title: string;
  value: string;
  body: string;
  rank: number;
  tiedPlayers: number;
  count: number;
};

export type AnnualTournamentHighlight = {
  tournamentId: string;
  title: string;
  date: string;
  place: number;
  formatType: string;
  formatName: string;
};

const formatNames: Record<string, string> = {
  classic: "Классика", phoenix: "Феникс", deep_stack: "Глубокий стек", bounty: "Баунти",
  boss_bounty: "Босс Баунти", win_the_button: "Победи на баттоне", mystery_bounty: "Мистери Баунти",
  crazy_pineapple: "Крейзи Пайнэппл", bomb_pot: "Бомб-пот", boost_rating: "Main Event",
  free_roll: "Фриролл", omaha_holdem_mix: "Омаха / Холдем микс", progressive_knockout: "Прогрессивный нокаут",
  qualification_final: "Финал квалификации",
};
const months = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
function formatName(type: string): string { return TOURNAMENT_TROPHY_FORMATS.find((format) => format.type === type)?.name ?? formatNames[type] ?? "Турнир"; }
function tournamentHighlight(row: AnnualResult): AnnualTournamentHighlight {
  return { tournamentId: row.tournamentId, title: row.title, date: displayDate(row.startAt), place: row.place, formatType: row.format, formatName: formatName(row.format) };
}

function displayDate(date: Date): string {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: WRAPPED_TIME_ZONE, day: "numeric", month: "long" }).format(date);
}
function monthIndex(date: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: WRAPPED_TIME_ZONE, month: "numeric" }).format(date)) - 1;
}
function ratio(n: number, d: number): number | null { return d ? Math.round((n / d) * 100) : null; }
function byCountThenName<T extends { count: number; name: string }>(a: T, b: T) { return b.count - a.count || a.name.localeCompare(b.name, "ru"); }

export function buildAnnualStatistics(
  playerId: string,
  rows: AnnualResult[],
  achievements: Array<{ code: string; completedAt: Date }>,
  asOf = new Date(),
  identity?: { displayName: string; username: string | null; avatarUrl: string | null },
): AnnualPlayerStatistics {
  const own = rows.filter((row) => row.playerId === playerId).sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const person = own[0];
  const noHistory = !person;
  const formats = new Map<string, { type: string; name: string; count: number; wins: number }>();
  const monthCounts = Array.from({ length: 12 }, () => 0);
  for (const row of own) {
    monthCounts[monthIndex(row.startAt)] += 1;
    const format = formats.get(row.format) ?? { type: row.format, name: formatName(row.format), count: 0, wins: 0 };
    format.count += 1;
    if (row.place === 1) format.wins += 1;
    formats.set(row.format, format);
  }
  const formatRows = [...formats.values()];
  const favorite = [...formatRows].sort(byCountThenName)[0] ?? null;
  const successful = formatRows.filter((item) => item.count >= 3).sort((a, b) => b.wins / b.count - a.wins / a.count || b.wins - a.wins || a.name.localeCompare(b.name, "ru"))[0] ?? null;
  const monthMax = Math.max(0, ...monthCounts);
  const activeMonth = monthMax ? monthCounts.findIndex((count) => count === monthMax) : -1;
  const wins = own.filter((row) => row.place === 1).length;
  const players = new Map<string, AnnualResult[]>();
  for (const row of rows) players.set(row.playerId, [...(players.get(row.playerId) ?? []), row]);
  const eligible = [...players.entries()]
    .filter(([, items]) => items.length >= MIN_RECOGNITION_SAMPLE)
    .map(([id, items]) => ({ id, items }));
  const rankMetric = (metric: AnnualRecognition["metric"], count: number, title: string, maximumRank: number, score: (items: AnnualResult[]) => number, minimumCount = 1, peers = eligible) => {
    if (own.length < MIN_RECOGNITION_SAMPLE || peers.length < MIN_RECOGNITION_COHORT || count < minimumCount) return null;
    const values = peers.map(({ id, items }) => ({ id, value: score(items) }));
    const ownValue = values.find((item) => item.id === playerId)?.value;
    if (ownValue === undefined) return null;
    const better = values.filter((item) => item.value > ownValue).length;
    const tiedPlayers = values.filter((item) => item.value === ownValue).length;
    const rank = better + 1;
    if (rank + tiedPlayers - 1 > maximumRank) return null;
    const value = rank === 1 && tiedPlayers === 1 ? "№1" : `ТОП-${maximumRank}`;
    const metricCount = recognitionMetricCount(metric, count);
    const distinction = tiedPlayers > 1
      ? `Делишь ${rank === 1 ? "первое" : `${rank}-е`} место: ${metricCount}. Вместе с тобой — ${playerCountPhrase(tiedPlayers - 1)}.`
      : `Единоличное ${rank === 1 ? "первое" : `${rank}-е`} место: ${metricCount}.`;
    const recognitionTitle = tiedPlayers > 1 ? "В числе лидеров" : metric === "wins" && maximumRank === 1 ? "Настоящий чемпион" : title;
    return { metric, title: recognitionTitle, value, body: distinction, rank, tiedPlayers, count } satisfies AnnualRecognition;
  };
  const candidates = [
    rankMetric("wins", wins, "Настоящий чемпион", 1, (items) => items.filter((row) => row.place === 1).length, 3),
    own.filter((row) => row.format === "deep_stack").length >= 5
      ? rankMetric("deep-stack-wins", own.filter((row) => row.format === "deep_stack" && row.place === 1).length, "Король глубокого стека", 3, (items) => items.filter((row) => row.format === "deep_stack" && row.place === 1).length, 2, eligible.filter(({ items }) => items.filter((row) => row.format === "deep_stack").length >= 5))
      : null,
    rankMetric("podiums", own.filter((row) => row.place <= 3).length, "Мастер финалов", 3, (items) => items.filter((row) => row.place <= 3).length, 5),
    rankMetric("formats-won", new Set(own.filter((row) => row.place === 1).map((row) => row.format)).size, "Универсальный игрок", 5, (items) => new Set(items.filter((row) => row.place === 1).map((row) => row.format)).size, 3),
    rankMetric("wins", wins, "В числе лучших", 5, (items) => items.filter((row) => row.place === 1).length, 3),
    rankMetric("tournaments", own.length, "Всегда в игре", 10, (items) => items.length, 15),
  ].filter((item): item is AnnualRecognition => item !== null);
  const recognition = candidates[0] ?? null;
  const catalog = ["intro", "first-tournament", "scale", "wins", "best-results", "top-three", "favorite-format", "strongest-format", "format-range", "active-month", ...(recognition ? ["recognition"] : []), "trophies", "final-card"];
  const ratingPoints = own.reduce((sum, row) => sum + row.ratingPoints, 0);
  return {
    year: 2026,
    player: { id: playerId, displayName: identity?.displayName ?? person?.displayName ?? "Игрок", username: identity?.username ?? person?.username ?? null, avatarUrl: identity?.avatarUrl ?? person?.avatarUrl ?? null },
    asOf: asOf.toISOString(), hasHistory: !noHistory,
    tournaments: own.length, wins, topThree: own.filter((row) => row.place <= 3).length,
    finalTables: null, finalTableRate: null,
    winRate: ratio(wins, own.length),
    // Historical rows have a non-null default-zero field, so the schema cannot
    // distinguish a verified zero from an old placeholder. Keep KO stories out.
    knockouts: null,
    ratingPoints,
    firstTournament: own[0] ? displayDate(own[0].startAt) : null,
    firstTournamentDetails: own[0] ? tournamentHighlight(own[0]) : null,
    bestResults: own.filter((row) => row.place <= 3).sort((a, b) => a.place - b.place || a.startAt.getTime() - b.startAt.getTime()).map(tournamentHighlight),
    favoriteFormat: favorite ? { name: favorite.name, count: favorite.count } : null,
    strongestFormat: successful ? { name: successful.name, wins: successful.wins, played: successful.count, rate: ratio(successful.wins, successful.count) ?? 0 } : null,
    formatsPlayed: formatRows.length, formatsWon: formatRows.filter((item) => item.wins > 0).length,
    mostActiveMonth: activeMonth >= 0 ? { name: months[activeMonth], count: monthMax } : null,
    formatWins: formatRows.filter((item) => item.wins > 0).map((item) => ({ format: item.name, count: item.wins })).sort((a, b) => b.count - a.count || a.format.localeCompare(b.format, "ru")),
    formatActivity: formatRows.map((item) => {
      const trophyFormat = TOURNAMENT_TROPHY_FORMATS.find((format) => format.type === item.type);
      return { type: item.type, slug: trophyFormat?.slug ?? null, name: item.name, played: item.count, wins: item.wins };
    }).sort((a, b) => b.played - a.played || a.name.localeCompare(b.name, "ru")),
    activityByMonth: months.map((name, month) => ({ name, count: monthCounts[month] })),
    achievements: achievements.flatMap((item) => {
      const definition = (ACHIEVEMENTS_CATALOG as readonly AchievementDefinition[]).find((achievement) => achievement.code === item.code);
      const familyVisual = definition?.family ? ACHIEVEMENT_FAMILIES[definition.family].visualKey : null;
      return definition ? [{ code: item.code, name: definition.name, description: definition.description, visualKey: definition.visualKey ?? familyVisual, tier: definition.tier ?? null, completedAt: item.completedAt.toISOString() }] : [];
    }),
    recognition,
    catalog,
    methodology: [
      "Период: 1 января 2026 — 1 января 2027, Europe/Moscow; дата окончания не включена.",
      "Турнир считается сыгранным при финальном результате с arrived=true или, для старых записей, при arrived=NULL и положительных рейтинговых очках.",
      "Включены только завершённые турниры и сохранённые результаты. Исправленные результаты учитываются при новом открытии.",
      "Финальный стол в модели не хранится, поэтому показатель не показываем. KO в старых строках неотличим от технического нуля и тоже скрыт.",
      "Рейтинговые очки суммируются как личный итог из замороженных значений, но не используются для сравнения игроков: формулы менялись.",
      "Персональное признание показывается только при достаточной годовой выборке: не менее пяти турниров у игрока и минимум одиннадцать игроков в группе. Место считается по фактическому числу побед, попаданий в рейтинговую зону, выигранных форматов или турниров; равные показатели делят место.",
    ],
  };
}

function playerCountPhrase(count: number): string {
  const last = count % 10; const lastTwo = count % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return `${count} другими игроками`;
  if (last === 1) return "ещё одним игроком";
  return `${count} другими игроками`;
}

function recognitionMetricCount(metric: AnnualRecognition["metric"], count: number): string {
  const plural = (one: string, few: string, many: string) => {
    const last = count % 10; const lastTwo = count % 100;
    return `${count} ${lastTwo >= 11 && lastTwo <= 14 ? many : last === 1 ? one : last >= 2 && last <= 4 ? few : many}`;
  };
  if (metric === "wins") return plural("победа за год", "победы за год", "побед за год");
  if (metric === "deep-stack-wins") return `${plural("победа", "победы", "побед")} в Deep Stack`;
  if (metric === "podiums") return plural("попадание в тройку", "попадания в тройку", "попаданий в тройку");
  if (metric === "formats-won") return plural("выигранный формат", "выигранных формата", "выигранных форматов");
  return plural("турнир за год", "турнира за год", "турниров за год");
}

export async function getAnnualStatistics(playerId: string, asOf = new Date()) {
  return db.transaction(async (tx) => {
    const rows = await tx.select({
      tournamentId: schema.results.tournamentId, title: schema.tournaments.title, startAt: schema.tournaments.startAt,
      format: schema.tournaments.tournamentType, place: schema.results.place, ratingPoints: schema.results.ratingPoints,
      knockouts: schema.results.knockouts, playerId: schema.results.playerId, displayName: schema.players.displayName,
      username: schema.players.username, customAvatarUrl: schema.players.customAvatarUrl, telegramAvatarUrl: schema.players.telegramAvatarUrl,
      arrived: schema.results.arrived,
    }).from(schema.results)
      .innerJoin(schema.tournaments, eq(schema.tournaments.id, schema.results.tournamentId))
      .innerJoin(schema.players, eq(schema.players.id, schema.results.playerId))
      .where(and(eq(schema.tournaments.status, "completed"), eq(schema.players.isBlocked, false), isNull(schema.players.mergedIntoPlayerId), gte(schema.tournaments.startAt, START), lt(schema.tournaments.startAt, END)));
    const canonicalRows: AnnualResult[] = rows.filter((row) => row.arrived === true || (row.arrived === null && row.ratingPoints > 0)).map((row) => ({
      tournamentId: row.tournamentId, title: row.title, startAt: row.startAt, format: row.format, place: row.place,
      ratingPoints: row.ratingPoints, knockouts: row.knockouts, playerId: row.playerId, displayName: row.displayName,
      username: row.username, avatarUrl: row.customAvatarUrl ?? row.telegramAvatarUrl,
    }));
    const [identity] = await tx.select({ displayName: schema.players.displayName, username: schema.players.username, customAvatarUrl: schema.players.customAvatarUrl, telegramAvatarUrl: schema.players.telegramAvatarUrl })
      .from(schema.players).where(eq(schema.players.id, playerId)).limit(1);
    const ownAchievements = await tx.select({ code: schema.playerAchievements.achievementCode, completedAt: schema.playerAchievements.completedAt })
      .from(schema.playerAchievements).where(and(eq(schema.playerAchievements.playerId, playerId), isNotNull(schema.playerAchievements.completedAt), gte(schema.playerAchievements.completedAt, START), lt(schema.playerAchievements.completedAt, END)));
    return buildAnnualStatistics(playerId, canonicalRows, ownAchievements.filter((item) => item.completedAt !== null).map((item) => ({ code: item.code, completedAt: item.completedAt! })), asOf, identity ? { displayName: identity.displayName, username: identity.username, avatarUrl: identity.customAvatarUrl ?? identity.telegramAvatarUrl } : undefined);
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
