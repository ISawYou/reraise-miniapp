import {
  FINAL_MONTH_LABEL,
  FINAL_MONTH_PRESET,
  type TournamentPreset,
} from "@/config/tournament-presets";

export const CREATE_TOURNAMENT_TYPE_OPTIONS: Array<{ value: TournamentPreset; label: string }> = [
  { value: "classic", label: "Classic" },
  { value: "phoenix", label: "Phoenix" },
  { value: "deep_stack", label: "Deep Stack" },
  { value: "bounty", label: "Bounty Hunters" },
  { value: "boss_bounty", label: "Boss Bounty" },
  { value: "win_the_button", label: "Win The Button" },
  { value: "mystery_bounty", label: "Mystery Bounty" },
  { value: "crazy_pineapple", label: "Crazy Pineapple" },
  { value: "bomb_pot", label: "Bomb Pot" },
  { value: "boost_rating", label: "Boost Rating" },
  { value: "free_roll", label: "Free-roll" },
  { value: "omaha_holdem_mix", label: "Omaha / Hold'em Mix" },
  { value: "progressive_knockout", label: "Progressive Knockout" },
  { value: FINAL_MONTH_PRESET, label: FINAL_MONTH_LABEL },
];

export const EDIT_TOURNAMENT_TYPE_OPTIONS: Array<{ value: TournamentPreset; label: string }> = [
  { value: "qualification_final", label: "ФИНАЛ ОТБОРА (закрытый, без рейтинга)" },
  { value: "classic", label: "Texas Classic" },
  { value: "phoenix", label: "Phoenix" },
  { value: "deep_stack", label: "Deep Stack" },
  { value: "bounty", label: "Bounty" },
  { value: "boss_bounty", label: "Boss Bounty" },
  { value: "win_the_button", label: "Win The Button" },
  { value: "mystery_bounty", label: "Mystery Bounty" },
  { value: "crazy_pineapple", label: "Crazy Pineapple" },
  { value: "bomb_pot", label: "Bomb Pot" },
  { value: "boost_rating", label: "Boost Rating" },
  { value: "free_roll", label: "Free-roll" },
  { value: "omaha_holdem_mix", label: "Omaha / Hold'em Mix" },
  { value: "progressive_knockout", label: "Progressive Knockout" },
  { value: FINAL_MONTH_PRESET, label: FINAL_MONTH_LABEL },
];
