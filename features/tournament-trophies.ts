import type { TournamentType } from "@/types/domain";
import type {
  CompletedTournamentVictoryCountRow,
  CompletedTournamentVictoryRow,
} from "@/lib/repositories/result/ResultRepository";

export const TOURNAMENT_TROPHY_FORMATS: ReadonlyArray<{
  type: TournamentType;
  slug: string;
  name: string;
}> = [
  { type: "classic", slug: "classic", name: "Классический" },
  { type: "qualification_final", slug: "qualification-final", name: "Финал квалификации" },
  { type: "phoenix", slug: "phoenix", name: "Феникс" },
  { type: "deep_stack", slug: "deep-stack", name: "Глубокий стек" },
  { type: "bounty", slug: "bounty", name: "Баунти" },
  { type: "boss_bounty", slug: "boss-bounty", name: "Босс Баунти" },
  { type: "win_the_button", slug: "win-the-button", name: "Победи на баттоне" },
  { type: "mystery_bounty", slug: "mystery-bounty", name: "Мистери Баунти" },
  { type: "crazy_pineapple", slug: "crazy-pineapple", name: "Крейзи Пайнэппл" },
  { type: "bomb_pot", slug: "bomb-pot", name: "Бомб-пот" },
  { type: "boost_rating", slug: "boost-rating", name: "Буст рейтинга" },
  { type: "free_roll", slug: "free-roll", name: "Фриролл" },
  { type: "omaha_holdem_mix", slug: "omaha-holdem-mix", name: "Омаха / Холдем микс" },
  { type: "progressive_knockout", slug: "progressive-knockout", name: "Прогрессивный нокаут" },
];

export type TournamentVictory = {
  tournamentId: string;
  title: string;
  startAt: string;
};

export type TournamentTrophy = (typeof TOURNAMENT_TROPHY_FORMATS)[number] & {
  victories: TournamentVictory[];
  count: number;
  earned: boolean;
  image: string;
};

export function formatVictoryCount(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  const word = mod100 >= 11 && mod100 <= 14 ? "побед" : mod10 === 1 ? "победа" : mod10 >= 2 && mod10 <= 4 ? "победы" : "побед";
  return `${count} ${word}`;
}

export function buildTournamentTrophyCollection(rows: CompletedTournamentVictoryRow[]) {
  const formatByType = new Map(TOURNAMENT_TROPHY_FORMATS.map((format) => [format.type, format]));
  const victoriesByType = new Map<TournamentType, TournamentVictory[]>();

  for (const row of rows) {
    const format = formatByType.get(row.tournament_type as TournamentType);
    if (!format) continue;
    const victories = victoriesByType.get(format.type) ?? [];
    victories.push({
      tournamentId: row.tournament_id,
      title: row.tournament_title,
      startAt: row.tournament_start_at,
    });
    victoriesByType.set(format.type, victories);
  }

  const summary = buildTournamentTrophySummary(
    Array.from(victoriesByType, ([tournament_type, victories]) => ({ tournament_type, count: victories.length })),
  );
  const trophies: TournamentTrophy[] = summary.trophies.map((trophy) => ({
    ...trophy,
    victories: victoriesByType.get(trophy.type) ?? [],
  }));

  return { ...summary, trophies };
}

export function buildTournamentTrophySummary(rows: CompletedTournamentVictoryCountRow[]) {
  const supportedTypes = new Set(TOURNAMENT_TROPHY_FORMATS.map((format) => format.type));
  const countByType = new Map<TournamentType, number>();
  for (const row of rows) {
    if (supportedTypes.has(row.tournament_type as TournamentType)) {
      countByType.set(row.tournament_type as TournamentType, row.count);
    }
  }

  const trophies: TournamentTrophy[] = TOURNAMENT_TROPHY_FORMATS.map((format) => {
    const count = countByType.get(format.type) ?? 0;
    return {
      ...format,
      victories: [],
      count,
      earned: count > 0,
      image: `/trophies/formats/${format.slug}.png`,
    };
  });

  return {
    totalVictories: trophies.reduce((total, trophy) => total + trophy.count, 0),
    trophies,
  };
}
