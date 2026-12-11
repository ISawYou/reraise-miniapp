import type { RatingPlace, TournamentType } from "@/types/domain";

/** Ruleset is independent from the rating engine implementation version. */
export const SCORING_RULES_VERSIONS = ["current", "bounty_rebalance_v1"] as const;
export type ScoringRulesVersion = (typeof SCORING_RULES_VERSIONS)[number];
export const DEFAULT_SCORING_RULES_VERSION: ScoringRulesVersion = "current";
export const SCORING_RULE_TRANSITION_CONFIRMATION = "ПЕРЕВЕСТИ НА НОВЫЕ ПРАВИЛА";
export const BOUNTY_REBALANCE_TYPES: ReadonlySet<TournamentType> = new Set([
  "bounty", "boss_bounty", "progressive_knockout",
]);

/**
 * One server policy for new-tournament defaults. The explicit `false` value
 * is the operational kill switch; unset/true means the approved version is
 * the default for the three bounty formats. Persisted versions stay canonical
 * for every tournament that already exists.
 */
export function isBountyRebalanceEnabled(value = process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1): boolean {
  return value !== "false";
}

export function getDefaultNewTournamentScoringRulesVersion(
  type: TournamentType,
  enabled = isBountyRebalanceEnabled(),
): ScoringRulesVersion {
  return enabled && BOUNTY_REBALANCE_TYPES.has(type) ? "bounty_rebalance_v1" : "current";
}

export const CURRENT_PKO_STARTING_BOUNTY = 6;
export const REBALANCED_PKO_STARTING_BOUNTY = 10;
export const REBALANCED_BOUNTY_KO_POINTS = 10;
export const REBALANCED_BOSS_ORDINARY_KO_POINTS = 5;
export const REBALANCED_BOSS_BONUS_POINTS = 10;
export const REBALANCED_PARTICIPATION_POINTS = 2;

export function getPkoStartingBounty(version: ScoringRulesVersion = DEFAULT_SCORING_RULES_VERSION): number {
  return version === "bounty_rebalance_v1" ? REBALANCED_PKO_STARTING_BOUNTY : CURRENT_PKO_STARTING_BOUNTY;
}

export class InfeasiblePlacementBudgetError extends Error {
  constructor(
    public readonly tournamentType: TournamentType,
    public readonly budget: number,
    public readonly ratedPlaces: number,
  ) {
    super(`Недостаточный фонд очков за места для ${tournamentType}: ${budget} очков на ${ratedPlaces} мест`);
    this.name = "InfeasiblePlacementBudgetError";
  }
}

/**
 * Exact-sum proportional allocation with one point reserved for every rated
 * place. Largest remainder ties resolve by ascending place number.
 */
export function allocateExactPlacementBudget(
  budget: number,
  places: readonly RatingPlace[],
  tournamentType: TournamentType,
): RatingPlace[] {
  if (!Number.isSafeInteger(budget) || budget < places.length) {
    throw new InfeasiblePlacementBudgetError(tournamentType, budget, places.length);
  }
  if (!places.length) return [];
  const weights = places.map((place) => place.points);
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  if (weights.some((value) => !Number.isSafeInteger(value) || value <= 0) || totalWeight <= 0) {
    throw new Error("Некорректные веса рейтинговых мест");
  }

  const distributable = budget - places.length;
  const exact = weights.map((weight) => (distributable * weight) / totalWeight);
  const floors = exact.map(Math.floor);
  let remainder = distributable - floors.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - floors[index], place: places[index].place }))
    .sort((a, b) => b.fraction - a.fraction || a.place - b.place);
  const awards = [...floors];
  for (const item of order) {
    if (remainder <= 0) break;
    awards[item.index] += 1;
    remainder -= 1;
  }
  return places.map((item, index) => ({ place: item.place, points: 1 + awards[index] }));
}

export function rebalancedPlacementBudget(input: {
  tournamentType: TournamentType;
  currentPlacementPool: number;
  uniquePlayers: number;
  physicalEntries: number;
  ratedPlaces: number;
}): number | null {
  const { tournamentType, currentPlacementPool: p, uniquePlayers: n, physicalEntries: e, ratedPlaces: m } = input;
  if (![p, n, e, m].every(Number.isSafeInteger) || p < 0 || n < 0 || e < n || m < 0 || m > n) {
    throw new Error("Некорректные входы для балансировки рейтингового пула");
  }
  const minimumPool = Math.max(Math.ceil(p / 5), m);
  if (tournamentType === "bounty" || tournamentType === "boss_bounty") {
    return Math.max(p - 5 * Math.max(0, e - 1), minimumPool);
  }
  if (tournamentType === "progressive_knockout") return Math.max(p - 5 * e - 5, minimumPool);
  return null;
}

export function getScoringRulesDescription(
  type: TournamentType,
  version: ScoringRulesVersion = DEFAULT_SCORING_RULES_VERSION,
): string[] {
  if (version === "bounty_rebalance_v1") {
    if (type === "bounty") return [
      "Участие — 2 очка. Обычный нокаут — 10 очков.",
      "Пул за места = max(P − 5 × max(0, E−1), ceil(20% P), M). P — естественный пул мест после действующего коэффициента дополнительных входов; E — все физические входы; E−1 — теоретическое число выбывших входов, а не число повторных входов; M — число рейтинговых мест. Сохраняются прежние места и доли, распределение точно сходится. Если действует минимум, общий выпуск может быть выше естественного.",
    ];
    if (type === "boss_bounty") return [
      "Участие — 2 очка. Обычный нокаут — 5 очков; при нокауте игрока со статусом Босс к обычным 5 начисляется дополнительный бонус +10.",
      "Кто имеет статус Босса и получает бонус, определяется действующими правилами турнира. Пул за места = max(P − 5 × max(0, E−1), ceil(20% P), M); P учитывает действующий коэффициент дополнительных входов, E−1 — теоретическое число выбывших физических входов, не число повторных входов. Прежние места и доли сохраняются, сумма распределения точная; минимум может увеличить общий выпуск.",
    ];
    if (type === "progressive_knockout") return [
      "Каждый вход создаёт баунти 10 очков. Доля нокаута делится 50/50: округлённая вниз половина идёт в рейтинг, остаток увеличивает баунти получателя; при нечётной доле лишнее очко остаётся в баунти.",
      "Повторный вход создаёт новое баунти 10 очков, ранее заработанные очки сохраняются. Победитель получает остаток один раз; совместные доли явно задаёт судья.",
      "Участие — 2 очка. Пул за места = max(P − 5E − 5, ceil(20% P), M); P — естественный пул мест с действующим коэффициентом дополнительных входов, E — все физические входы, M — число рейтинговых мест. Прежние места и доли сохраняются, сумма распределения точная; минимум может увеличить общий выпуск.",
    ];
  }
  if (type === "bounty") return ["Участие — 2 очка. Обычный нокаут — 5 очков."];
  if (type === "boss_bounty") return ["Участие — 2 очка. Обычный нокаут — 5 очков; при нокауте игрока со статусом Босс к ним начисляется дополнительный бонус +10 очков (итого +15)."];
  if (type === "progressive_knockout") return [
    "Каждый вход создаёт баунти 6 очков. При нокауте половина доли (вниз) идёт в рейтинг, остаток увеличивает баунти; победитель получает свой остаток один раз.",
  ];
  return [];
}
