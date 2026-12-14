import type { TournamentKind, TournamentType, TournamentParticipant } from "@/types/domain";
import { getScoringRulesDescription, type ScoringRulesVersion } from "@/lib/rating-scoring-rules";

// The ONE canonical rating-eligibility check -- a tournament with
// is_final=true is a championship ("на звание чемпиона Твери по покеру"),
// not a rating tournament, regardless of its persisted tournament_type
// (always "classic" for Final Month, kept only for schema compatibility --
// see lib/db/schema/tournaments.ts's isFinal comment). Every rating
// boundary (completion, the Late Registration rating_places snapshot, the
// Poker Clock integration's rating preview, and rank-movement's "latest
// tournament" selection) reads this instead of re-deriving is_final logic
// locally, so there is exactly one place that decides "does this
// tournament ever produce/represent rating points".
export function isRatingEligibleTournament(tournament: { is_final: boolean; tournament_type?: TournamentType; rating_enabled?: boolean | null }): boolean {
  if (tournament.rating_enabled != null) return tournament.rating_enabled;
  return !tournament.is_final && tournament.tournament_type !== "qualification_final";
}

/** Live `rebuys` stores total entries, including the free initial entry. */
export function getTournamentMaxTotalEntries(tournament: { tournament_type?: TournamentType; max_reentries?: number | null }): number | null {
  if (tournament.tournament_type === "qualification_final") return 1;
  if (tournament.max_reentries != null) return 1 + tournament.max_reentries;
  return tournament.tournament_type === "phoenix" ? 2 : null;
}

export function getTournamentKindLabel(kind: TournamentKind): string {
  if (kind === "paid") return "Платный";
  if (kind === "cash") return "Кэш";
  return "Бесплатный";
}

export function getTournamentKindGradient(kind: TournamentKind): string {
  if (kind === "paid") return "from-amber-700/35";
  if (kind === "cash") return "from-cyan-700/30";
  return "from-emerald-700/45";
}

export function getRegistrationStatus(
  registeredCount: number,
  maxPlayers: number
): "registered" | "waitlist" {
  return registeredCount < maxPlayers ? "registered" : "waitlist";
}

export function getTournamentTypeLabel(type: TournamentType): string {
  switch (type) {
    case "qualification_final":
      return "ФИНАЛ ОТБОРА";
    case "phoenix":
      return "Phoenix";
    case "deep_stack":
      return "Deep Stack";
    case "bounty":
      return "Bounty";
    case "boss_bounty":
      return "Boss Bounty";
    case "win_the_button":
      return "Win The Button";
    case "mystery_bounty":
      return "Mystery Bounty";
    case "crazy_pineapple":
      return "Crazy Pineapple";
    case "bomb_pot":
      return "Bomb Pot";
    case "boost_rating":
      return "Boost Rating";
    case "free_roll":
      return "Free-roll";
    case "progressive_knockout":
      return "Progressive Knockout";
    case "omaha_holdem_mix":
      return "Omaha / Hold'em Mix";
    case "classic":
    default:
      return "Texas Classic";
  }
}

// 2 -> "2", 2.0 -> "2", 1.5 -> "1.5", 1.25 -> "1.25" (numeric(5,2) column).
export function formatPlacementPointsMultiplier(multiplier: number): string {
  return String(Math.round(multiplier * 100) / 100);
}

// Small presentation marker for Boost Rating tournaments
// ("BOOST RATING ×2"). null for every other type -- the tournament TITLE
// stays whatever the admin set (e.g. "RERAISE MAIN EVENT").
export function getBoostRatingBadge(tournament: {
  tournament_type: TournamentType;
  placement_points_multiplier?: number | null;
}): string | null {
  if (tournament.tournament_type === "phoenix") {
    const value = tournament.placement_points_multiplier ?? 1;
    return value === 1 ? null : `PHOENIX ×${formatPlacementPointsMultiplier(value).replace(".", ",")}`;
  }
  if (tournament.tournament_type !== "boost_rating") return null;
  return `BOOST RATING ×${formatPlacementPointsMultiplier(tournament.placement_points_multiplier ?? 1)}`;
}

export function supportsMysteryBounty(type: TournamentType): boolean {
  return type === "mystery_bounty";
}

export function getTournamentTypeMultiplier(type: TournamentType): number {
  if (type === "phoenix" || type === "win_the_button") {
    return 1.2;
  }

  return 1;
}

export function supportsTournamentKnockouts(type: TournamentType): boolean {
  return type === "bounty" || type === "boss_bounty";
}

export function supportsTournamentBossKnockouts(type: TournamentType): boolean {
  return type === "boss_bounty";
}

/** Compact, player-facing scoring lines. Detailed calculation rules live in
 * the rating rules document; these lines are selected from the tournament's
 * persisted scoring version. */
export function getTournamentPublicScoringLines(
  type: TournamentType,
  scoringRulesVersion: ScoringRulesVersion = "current",
  formula: "legacy" | "v2" = "legacy",
): string[] {
  const rebalanced = scoringRulesVersion === "bounty_rebalance_v1";
  if (type === "bounty") return [
    `+${rebalanced ? 10 : 5} очков за нокаут`,
    "+2 очка за участие",
    "Очки за итоговое место",
  ];
  if (type === "boss_bounty") return [
    "+5 очков за нокаут",
    "+10 дополнительных очков за выбивание Босса или за нокаут, совершённый Боссом",
    "+2 очка за участие",
    "Очки за итоговое место",
  ];
  if (type === "progressive_knockout") return [
    `${rebalanced ? 10 : 6} очков — стартовый баунти`,
    "Половина нокаута идёт в рейтинг, половина увеличивает твой баунти.",
    "+2 очка за участие",
    "Очки за итоговое место",
  ];
  return getTournamentTypeBonusLines(type, formula, scoringRulesVersion);
}

/** Stored descriptions are never rewritten. Surface only explicit, reliably
 * detectable conflicts between generated scoring copy and the frozen rules. */
export function getTournamentDescriptionScoringConflict(
  type: TournamentType,
  scoringRulesVersion: ScoringRulesVersion,
  description: string | null | undefined,
): boolean {
  if (!description || !["bounty", "boss_bounty", "progressive_knockout"].includes(type)) return false;
  const text = description.toLocaleLowerCase("ru-RU");
  const ambiguousScoringAmount = text.split(/[.!?\n]+/).some((sentence) =>
    /(?:нокаут|\bko\b|баунти|рейтингов\w*\s+очк)/i.test(sentence) && /\d/.test(sentence),
  );
  if (type === "bounty") {
    const amounts = [...text.matchAll(/(?:обычный\s+)?нокаут[^.!?\n]{0,60}?(\+?\d+)\s*(?:очк|балл)/g)]
      .map((match) => Number(match[1]));
    if (!amounts.length) return ambiguousScoringAmount;
    return amounts.some((amount) => amount !== (scoringRulesVersion === "bounty_rebalance_v1" ? 10 : 5));
  }
  if (type === "boss_bounty") {
    const ordinary = [...text.matchAll(/обычный\s+нокаут[^.!?\n]{0,60}?(\+?\d+)\s*(?:очк|балл)/g)]
      .map((match) => Number(match[1]));
    const boss = [...text.matchAll(/(?:бонус|boss\s*ko)[^.!?\n]{0,60}?(\+?\d+)\s*(?:очк|балл)/g)]
      .map((match) => Number(match[1]));
    if (!ordinary.length && !boss.length) return ambiguousScoringAmount;
    return ordinary.some((amount) => amount !== 5) || boss.some((amount) => amount !== 10);
  }
  const amounts = [...text.matchAll(/(?:каждый\s+(?:фактический\s+)?вход|стартов\w*\s+баунти|баунти\s+за\s+вход)[^.!?\n]{0,100}?(\d+)\s*(?:рейтинговых\s+)?(?:очк|балл)/g)]
    .map((match) => Number(match[1]));
  if (!amounts.length) return ambiguousScoringAmount;
  return amounts.some((amount) => amount !== (scoringRulesVersion === "bounty_rebalance_v1" ? 10 : 6));
}

/** Remove only recognizable generated rating copy from the public description.
 * Persisted text is left untouched; custom conditions and qualification text
 * remain in place. Ambiguous scoring text is surfaced by the admin editor. */
export function normalizeTournamentDescriptionForPublic(
  type: TournamentType,
  scoringRulesVersion: ScoringRulesVersion,
  description: string | null | undefined,
): string {
  if (!description || !["bounty", "boss_bounty", "progressive_knockout"].includes(type)) return description ?? "";
  const paragraphs = description.split(/\n{2,}/);
  return paragraphs.map((paragraph) => paragraph
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.replace(
      /^повторный вход созда[её]т нов(?:ое|ый) баунти\s+(?:6|10)\s*очк(?:а|о|и|ов)?/i,
      "Повторный вход создаёт новый баунти",
    ))
    .filter((sentence) => {
      const normalized = sentence.trim().toLocaleLowerCase("ru-RU");
      if (/^участие\s*[—-]\s*2\s*очк(?:а|о|и|ов)?\.?$/.test(normalized)) return false;
      if (type === "bounty" && /^обычный нокаут\s*[—-]\s*\+?(?:5|10)\s*очк(?:а|о|и|ов)?\.?$/.test(normalized)) return false;
      if (type === "boss_bounty" && /^обычный нокаут\s*[—-]\s*\+?5\s*очк(?:а|о|и|ов)?\.?$/.test(normalized)) return false;
      if (type === "boss_bounty" && /^участие\s*[—-]\s*2\s*очк(?:а|о|и|ов)?\.\s*обычный нокаут\s*[—-]\s*5\s*очков; при нокауте игрока со статусом босс к обычным 5 начисляется дополнительный бонус \+10(?: очков)?(?: \(итого \+15\))?\.?$/.test(normalized)) return false;
      if (type === "boss_bounty" && /^дополнительный бонус\s*\+?10\s*(?:очк(?:а|о|и|ов)?\s*)?(?:за выбивание босса или за нокаут, совершённый боссом)\.?$/.test(normalized)) return false;
      if (/^каждый вход созда[её]т (?:стартовый )?баунти\s+(?:6|10)\s*очк(?:а|о|и|ов)?\.?$/.test(normalized)) return false;
      if (type === "bounty" || type === "boss_bounty") {
        if (/^пул за места = max\(p − 5 × max\(0, e−1\), ceil\(20% p\), m\)\.?$/.test(normalized)) return false;
      }
      if (type === "progressive_knockout" && /^пул за места = max\(p − 5e − 5, ceil\(20% p\), m\)\.?$/.test(normalized)) return false;
      return true;
    })
    .join(" "))
    .filter((paragraph) => paragraph.trim())
    .join("\n\n");
}

export function getTournamentTypeBonusLines(type: TournamentType, formula: "legacy" | "v2" = "legacy", scoringRulesVersion: ScoringRulesVersion = "current"): string[] {
  if (scoringRulesVersion === "bounty_rebalance_v1" && ["bounty", "boss_bounty", "progressive_knockout"].includes(type)) return getScoringRulesDescription(type, scoringRulesVersion);
  if (type === "boss_bounty") return getScoringRulesDescription(type, scoringRulesVersion);
  const lines: string[] = [];
  const multiplier = getTournamentTypeMultiplier(type);

  if (multiplier > 1 && formula === "legacy") {
    lines.push(`Бонус рейтинга x${multiplier.toFixed(2)}`);
  }

  if (type === "progressive_knockout") {
    lines.push("PKO: 6 очков за каждый вход; 50% KO в рейтинг, 50% растущий баунти");
  }
  if (supportsTournamentKnockouts(type)) {
    lines.push("Нокауты: +5 очков");
  }

  if (supportsTournamentBossKnockouts(type)) {
    lines.push("Boss-нокауты: +10 очков");
  }

  return lines;
}

export function getTournamentTypeInstructionLines(type: TournamentType, scoringRulesVersion: ScoringRulesVersion = "current"): string[] {
  if (type === "progressive_knockout" && scoringRulesVersion === "bounty_rebalance_v1") return getScoringRulesDescription(type, scoringRulesVersion);
  if (type === "progressive_knockout") return [
    "Каждый вход создаёт 6 очков баунти; нокаут делится: половина в рейтинг, половина увеличивает ваше баунти.",
    "При нечётном числе очков остаток идёт в растущий баунти. После повторного входа баунти сбрасывается до 6, заработанные очки сохраняются.",
    "Победитель получает оставшееся собственное баунти после завершения. Совместные нокауты распределяет судья.",
  ];
  if (type !== "omaha_holdem_mix") return [];
  return [
    "Уровень 1 — Texas Hold'em, уровень 2 — Pot-Limit Omaha; затем форматы чередуются на каждом уровне.",
    "Перерыв не меняет порядок чередования. Если текущий уровень или состояние часов неизвестны, ориентируйтесь на объявление дилера.",
    "В Omaha: 4 закрытые карты, ровно 2 из руки и ровно 3 с доски.",
    "Pot-Limit: максимальная ставка ограничена размером банка с учётом требуемого колла.",
  ];
}

// Display-only "По рейтингу" convenience sort for the Registration tab's
// participant list (app/tournaments/[id]/page.tsx) -- never mutates
// registration order in the DB, just the array the tab happens to render.
// `participant.rating` is already the raw current-season points total
// getTournamentParticipants computed for everyone (features/tournaments.ts)
// -- no second rating formula, and a "Вне зачёта" player's real points sort
// exactly like anyone else's. Array.prototype.sort is a stable sort, so
// equal ratings (including every 0/no-rating participant) keep their
// original registration order, which also naturally puts every 0 after
// every positive rating without any extra tie-break logic.
export function sortParticipantsByRating<T extends Pick<TournamentParticipant, "rating">>(
  participants: T[],
): T[] {
  return [...participants].sort((a, b) => b.rating - a.rating);
}

// Canonical "В игре" ordering for the player-facing live-roster split
// (app/tournaments/[id]/page.tsx). Same primary key/direction as
// sortParticipantsByRating above -- rating descending, no second rating
// formula -- extended with an explicit, deterministic tie-break
// (display_name, then player_id) since the live roster's poll order has no
// pre-existing "registration order" convention to fall back on the way
// sortParticipantsByRating's plain stable sort does.
export function sortActivePlayersByRating<
  T extends { rating: number | null; displayName: string; playerId: string },
>(players: T[]): T[] {
  return [...players].sort((a, b) => {
    const ratingDiff = (b.rating ?? 0) - (a.rating ?? 0);
    if (ratingDiff !== 0) return ratingDiff;
    const nameDiff = a.displayName.localeCompare(b.displayName);
    if (nameDiff !== 0) return nameDiff;
    return a.playerId.localeCompare(b.playerId);
  });
}

// Canonical "Выбыли" ordering -- numeric derived place ascending (best/
// latest finish first). `place` is read as-is, never recalculated here (see
// PublicActiveTournamentPlayer's doc comment -- it's the same derived
// placement algorithm Google Sheets and the Poker Clock integration use). A
// player whose canonical place is temporarily null sorts after every known
// place, never guessed at.
export function sortEliminatedPlayersByPlace<T extends { place: number | null }>(
  players: T[]
): T[] {
  return [...players].sort((a, b) => {
    if (a.place === null && b.place === null) return 0;
    if (a.place === null) return 1;
    if (b.place === null) return -1;
    return a.place - b.place;
  });
}

// Splits ONE live roster poll (every arrived player, active and eliminated
// alike -- see PublicActiveTournamentPlayer) into the "В игре"/"Выбыли"
// sections app/tournaments/[id]/page.tsx renders, each already in its
// canonical display order. Every row the roster contains is arrived by
// construction (getActiveTournamentPlayersForPublicView never returns a
// non-arrived player -- see features/tournaments.ts), so `eliminated` alone
// decides the section; nothing here re-derives arrival or elimination.
// Extracted as one pure function so the "В игре"/"Выбыли" split itself is
// unit-testable without rendering the page.
export function splitTournamentLiveRoster<
  T extends { eliminated: boolean; rating: number | null; place: number | null; displayName: string; playerId: string },
>(players: T[]): { active: T[]; eliminated: T[] } {
  return {
    active: sortActivePlayersByRating(players.filter((player) => !player.eliminated)),
    eliminated: sortEliminatedPlayersByPlace(players.filter((player) => player.eliminated)),
  };
}

export function getExpectedPrizePlaces(uniquePlayersCount: number): number {
  if (uniquePlayersCount <= 0) {
    return 0;
  }

  return Math.min(Math.max(Math.ceil(uniquePlayersCount * 0.3), 3), uniquePlayersCount);
}
