import type { TournamentType } from "@/types/domain";
import type { TournamentInsert } from "@/lib/repositories/tournament/TournamentRepository";
import { normalizePlacementPointsMultiplier } from "@/config/tournament-presets";
import type { TournamentScoringRulesVersion } from "@/types/domain";
import { getDefaultNewTournamentScoringRulesVersion, isBountyRebalanceEnabled } from "@/lib/rating-scoring-rules";
// Shared canonical create defaults; callable inside an existing DB transaction.
export type TournamentCreationInput = {
  title: string;
  description: string;
  location: string;
  start_at: string;
  max_players: number;
  tournament_type: TournamentType;
  starting_stack?: number | null;
  late_registration_ends_at?: string | null;
  rating_guarantee?: number | null;
  // Only kept for boost_rating; every other type is normalized to 1.
  placement_points_multiplier?: number | null;
  // Absent/undefined is treated exactly like false -- every pre-existing
  // caller that doesn't know about "Финал месяца" keeps creating normal,
  // publicly self-registerable tournaments unchanged.
  is_final?: boolean;
  registration_mode?: "public" | "invite_only";
  rating_enabled?: boolean;
  max_reentries?: number | null;
  reentry_fee_rub?: number | null;
  scoring_rules_version?: TournamentScoringRulesVersion;
};
export function assertTournamentCreationShape(input:TournamentCreationInput) {
  if (input.tournament_type === "qualification_final" && (input.max_players !== 18 || input.is_final)) throw new Error("Финал отбора: ровно 18 мест, отдельный от Финала месяца тип");
  if (input.tournament_type === "progressive_knockout" && input.is_final) throw new Error("Progressive Knockout не может быть финалом месяца без рейтинга");
  if (input.registration_mode !== undefined && !["public", "invite_only"].includes(input.registration_mode)) throw new Error("Неизвестный режим регистрации");
  if (input.max_reentries != null && (!Number.isInteger(input.max_reentries) || input.max_reentries < 0 || (input.tournament_type === "phoenix" && input.max_reentries > 1))) throw new Error("Для Phoenix допустима максимум одна повторная регистрация");
  if (input.reentry_fee_rub != null && (!Number.isInteger(input.reentry_fee_rub) || input.reentry_fee_rub < 0)) throw new Error("Стоимость re-entry должна быть целым неотрицательным числом");
  if (input.scoring_rules_version === "bounty_rebalance_v1" && !isBountyRebalanceEnabled()) throw new Error("Новая версия рейтинга отключена для новых турниров");
  if (input.scoring_rules_version === "bounty_rebalance_v1" && !["bounty", "boss_bounty", "progressive_knockout"].includes(input.tournament_type)) throw new Error("Новые рейтинговые правила применимы только к Bounty, Boss Bounty и Progressive Knockout");
}
export function prepareTournamentCreation(input:TournamentCreationInput,seasonId:string):TournamentInsert {
  const scoringRulesVersion = input.scoring_rules_version ?? getDefaultNewTournamentScoringRulesVersion(input.tournament_type);
  const normalized = { ...input, scoring_rules_version: scoringRulesVersion };
  assertTournamentCreationShape(normalized);
  return {
    title: input.title,
    description: input.description,
    location: input.location,
    start_at: input.start_at,
    max_players: input.max_players,
    kind: "free",
    tournament_type: input.tournament_type,
    status: "open",
    season_id: seasonId,
    starting_stack: input.tournament_type === "qualification_final" || input.tournament_type === "phoenix" ? 50000 : input.starting_stack ?? null,
    late_registration_ends_at: input.tournament_type === "qualification_final" ? null : input.late_registration_ends_at ?? null,
    rating_guarantee: input.rating_guarantee ?? null,
    placement_points_multiplier: normalizePlacementPointsMultiplier(
      input.tournament_type,
      input.placement_points_multiplier
    ),
    is_final: input.is_final ?? false,
    registration_mode: input.registration_mode ?? "public",
    rating_enabled: input.rating_enabled ?? (input.is_final !== true && input.tournament_type !== "qualification_final"),
    max_reentries: input.max_reentries ?? (input.tournament_type === "phoenix" ? 1 : null),
    reentry_fee_rub: input.reentry_fee_rub ?? null,
    scoring_rules_version: scoringRulesVersion,
  };
}
