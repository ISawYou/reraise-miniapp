export type RegistrationStatus =
  | "registered"
  | "waitlist"
  | "cancelled"
  | "attended";

export type TournamentStatus =
  | "draft"
  | "open"
  | "closed"
  | "completed";

// 'operator' = on-site tournament admin (restricted, see lib/roles.ts);
// 'admin' keeps meaning Super Admin (unrestricted), unchanged.
export type PlayerRole = "player" | "operator" | "admin";
export type TournamentKind = "free" | "paid" | "cash";
export type TournamentType =
  | "classic"
  | "qualification_final"
  | "phoenix"
  | "deep_stack"
  | "bounty"
  | "boss_bounty"
  | "win_the_button"
  | "mystery_bounty"
  | "crazy_pineapple"
  | "bomb_pot"
  | "boost_rating"
  | "free_roll"
  | "omaha_holdem_mix"
  | "progressive_knockout";

export type Player = {
  id: string;
  telegram_id: number | null;
  email?: string | null;
  username: string | null;
  display_name: string;
  admin_display_name?: string;
  telegram_avatar_url?: string;
  custom_avatar_url?: string;
  avatar_updated_at?: string;
  role: PlayerRole;
  is_blocked?: boolean;
  accepted_terms_at?: string;
  accepted_terms_version?: string;
  profile_completed_at?: string;
  nickname_status?: "approved" | "pending";
  pending_display_name?: string;
  can_access_free?: boolean;
  can_access_paid?: boolean;
  can_access_cash?: boolean;
  referral_count?: number;
  free_reentries_balance?: number;
  yandex_review_bonus_claimed?: boolean;
  // See types/database.ts's PlayerRow.club_discount_percent doc comment --
  // same field, same LIVE-only semantics (a completed tournament's actual
  // applied discount is frozen on TournamentResult.club_discount_percent
  // instead, never re-read from here).
  club_discount_percent?: number;
  // Account merge (see lib/player-merge.ts) -- set once a player row is
  // soft-merged into another. Every identity-resolution path must follow
  // this to the canonical row (lib/canonical-player.ts) rather than acting
  // on a merged-away player directly.
  merged_into_player_id?: string | null;
  merged_at?: string | null;
  created_at: string;
};

export type RatingFormulaVersion = "legacy" | "v2";
export type TournamentScoringRulesVersion = "current" | "bounty_rebalance_v1";

export type RatingPlace = {
  place: number;
  points: number;
};

export type TournamentLateRegistrationSnapshot = {
  tournament_id: string;
  closed_at: string;
  arrived_players_count: number;
  initial_stacks_count: number;
  total_entries_count: number;
  rebuys_count: number;
  addons_count: number;
  tournament_type: TournamentType;
  rating_formula_version: RatingFormulaVersion;
  scoring_rules_version?: TournamentScoringRulesVersion;
  rating_guarantee: number | null;
  rating_places: RatingPlace[];
};


export type Tournament = {
  // Read-only projection of canonical frozen snapshot; never persisted on tournaments.
  frozen_rating_places_count?: number | null;
  id: string;
  title: string;
  start_at: string;
  max_players: number;
  starting_stack?: number | null;
  late_registration_ends_at?: string | null;
  kind: TournamentKind;
  tournament_type: TournamentType;
  season_id: string | null;
  status: TournamentStatus;
  created_at: string;
  description?: string
  location?: string
  google_sheet_tab_name?: string | null;
  // Rating Engine v2: which formula this tournament's results were/will be
  // computed with -- frozen at completion time. "legacy" for every
  // tournament that existed before the v2 migration; "v2" for everything
  // created afterwards. See features/rating.ts vs features/rating-v2.ts.
  rating_formula_version: RatingFormulaVersion;
  scoring_rules_version?: TournamentScoringRulesVersion;
  // Phoenix Rating Guarantee (spec §15) -- admin-set minimum floor TOTAL rating
  // pool (participation + placement). null = no guarantee. Only meaningful
  // for tournament_type = "phoenix".
  rating_guarantee: number | null;
  // Boost Rating placement multiplier -- multiplies ONLY itm (placement)
  // points, never participation. 1 for every non-boost_rating tournament
  // (column default, and create/update normalize it). See
  // features/rating-v2.ts::applyPlacementPointsMultiplier.
  placement_points_multiplier: number;
  // "Финал месяца" preset marker (see config/tournament-presets.ts) --
  // persisted tournament_type stays "classic" even when this is true.
  // Drives invite-only registration (features/tournaments.ts) and the
  // special Home/detail presentation. Never inferred from title/description.
  is_final: boolean;
  registration_mode?: "public" | "invite_only";
  rating_enabled?: boolean | null;
  max_reentries?: number | null;
  reentry_fee_rub?: number | null;
};

export type Registration = {
  id: string;
  player_id: string;
  tournament_id: string;
  status: RegistrationStatus;
  created_at: string;
};

export type Result = {
  id: string;
  tournament_id: string;
  player_id: string;
  place: number;
  rating_points: number;
  created_at: string;
};

export type TournamentParticipant = {
  registration_id: string;
  player_id: string;
  status: "registered" | "attended" | "waitlist";
  created_at: string;
  username: string | null;
  display_name: string;
  telegram_avatar_url?: string;
  custom_avatar_url?: string;
  rating: number;
};

export type TournamentResultInput = {
  player_id: string;
  place: number;
  reentries: number;
  knockouts: number;
  boss_knockouts?: number;
  mystery_bounty_points?: number;
  addons?: number;
  // How many free re-entries this player used in this tournament -- see
  // lib/db/schema/results.ts's freeReentries doc comment. Unrelated to
  // Player.free_reentries_balance below.
  free_reentries?: number;
  rating_points: number;
  // Rating Breakdown -- see lib/repositories/result/ResultRepository.ts's
  // ResultInsert for why these stay optional/nullable rather than required.
  arrived?: boolean | null;
  participation_points?: number | null;
  knockout_points?: number | null;
  boss_bounty_points?: number | null;
  itm_points?: number | null;
  // Not persisted -- only used to name players in place-validation error
  // messages (lib/tournament-results-validation.ts). Falls back to
  // player_id when omitted.
  display_name?: string;
};

export type TournamentResult = {
  player_id: string;
  place: number;
  knockouts: number;
  // Frozen progressive-knockout rating component. Nullable is intentional:
  // legacy results may not have a known breakdown value.
  knockout_points?: number | null;
  boss_knockouts?: number;
  mystery_bounty_points?: number;
  itm_points?: number | null;
  field_size?: number;
  reentries: number;
  addons?: number;
  free_reentries?: number;
  rating_points: number;
  username: string | null;
  display_name: string;
};

// Mystery Bounty — frozen snapshot computed once when an admin closes Late
// Registration for a `tournament_type: "mystery_bounty"` tournament. See
// docs/MYSTERY_BOUNTY_RESEARCH.md — deliberately its own domain, not folded
// into Tournament/TournamentLiveEntry: it tracks a one-time pool/envelope
// calculation, not per-player live state.
export type MysteryBountyStatus = "pending_envelopes" | "active";

export type MysteryBountySnapshot = {
  tournament_id: string;
  late_registration_status: "open" | "closed";
  status: MysteryBountyStatus;
  players_count: number;
  // Raw sum of the shared "Re-buy" field across arrived players — Total
  // Entries (Initial Entries + Rebuys), not a rebuy count on its own.
  total_entries_count: number;
  // Derived: max(0, total_entries_count - players_count). Kept for
  // display/diagnostics; the Mystery Pool formula uses total_entries_count
  // directly.
  rebuys_count: number;
  addons_count: number;
  active_players_count: number;
  mystery_pool: number;
  envelope_count: number;
  small_count: number;
  small_value: number;
  medium_count: number;
  medium_value: number;
  jackpot_value: number;
  closed_at: string;
  activated_at: string | null;
  recalculated_at: string | null;
};

export type TournamentLiveEntry = {
  id: string;
  tournament_id: string;
  registration_id: string;
  player_id: string;
  display_name: string;
  username: string | null;
  registration_status: "registered" | "attended";
  arrived: boolean;
  rebuys: number;
  addons: number;
  knockouts: number;
  boss_knockouts?: number;
  place: number | null;
  sheet_row_number: number | null;
};

export type TournamentPlayerElimination = {
  player_id: string;
  eliminated: boolean;
  eliminated_at: string | null;
};

export type PlayerAchievement = {
  id: string;
  player_id: string;
  achievement_code: string;
  current_value: number;
  completed_at: string | null;
  updated_at: string;
};
