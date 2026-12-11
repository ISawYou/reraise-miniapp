import type { TournamentType } from "@/types/domain";

// "Финал месяца" is a CREATE/EDIT UI preset, not a persisted TournamentType
// (see lib/db/schema/tournaments.ts's isFinal column comment) -- selecting
// it always submits tournament_type="classic" + is_final=true. Every other
// consumer (rating, tournament helpers, Poker Clock, the DB CHECK
// constraint) keeps working with the real, unchanged TournamentType only.
// TournamentPreset exists purely for the admin create/edit type selector.
export type TournamentPreset = TournamentType | "final_month";

export const FINAL_MONTH_PRESET = "final_month" as const;

export const FINAL_MONTH_LABEL = "Финал месяца";

// Intentionally short -- no starting stack / Add-on sentence appended,
// unlike the normal per-type templates below. The final has no separate
// stack configuration; do not merge this with the normal templates'
// stack/Add-on suffix logic.
export const FINAL_MONTH_TEMPLATE = {
  title: "ФИНАЛ МЕСЯЦА",
  description:
    "Финальный турнир месяца РЕРЕЙЗ. В игре встретятся сильнейшие участники месяца, чтобы определить победителя финала. Состав турнира формируется по приглашению.",
};

// Single source of truth for the create/edit auto-fill title+description
// templates -- shared by app/admin/tournaments/create/page.tsx and
// app/admin/tournaments/[id]/edit/page.tsx so the copy can't drift between
// the two screens. Each screen keeps its own TOURNAMENT_TYPE_OPTIONS labels
// (they already differ slightly, e.g. "Classic" vs "Texas Classic") --
// only this template content (title/description actually filled into the
// form) is shared.
export const TOURNAMENT_PRESET_TEMPLATES: Record<
  TournamentPreset,
  { title: string; description: string }
> = {
  [FINAL_MONTH_PRESET]: FINAL_MONTH_TEMPLATE,
  qualification_final: {
    title: "ФИНАЛ ОТБОРА",
    description: "Закрытый бесплатный финал отбора: 18 подтверждённых участников, стартовый стек 50 000. Без повторных и дополнительных входов и поздней регистрации. Игра до трёх оставшихся участников — все трое проходят в сборную без распределения мест 1–3. Сезонные и квалификационные очки не начисляются.",
  },
  classic: {
    title: "CLASSIC",
    description: "Классический турнир без дополнительных механик. Главная задача - пройти как можно дальше и занять высокое место. Повторные и дополнительные входы увеличивают общий рейтинговый пул турнира. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
  },
  bounty: {
    title: "BOUNTY HUNTERS",
    description: "Турнир, где важны не только итоговое место, но и выбитые соперники. Количество рейтинговых очков за нокаут указано в правилах конкретного турнира, поэтому заработать рейтинг можно ещё до финального стола. Для утверждённой версии правил пул мест не ниже 20% естественного пула и одного очка за каждое рейтинговое место. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
  },
  boss_bounty: {
    title: "BOSS BOUNTY",
    description: "Bounty-турнир с дополнительной охотой на Боссов. Очки за обычные и специальные нокауты указаны в рейтинговых правилах конкретного турнира. Итоговое место также влияет на рейтинг. Для утверждённой версии правил пул мест не ниже 20% естественного пула и одного очка за каждое рейтинговое место. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
  },
  win_the_button: {
    title: "WIN THE BUTTON",
    description: "Турнир с дополнительной борьбой за позицию. Победитель раздачи получает баттон на следующую - выигрывай банки, забирай позицию и используй преимущество за столом. Повторные и дополнительные входы увеличивают рейтинговый пул. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
  },
  deep_stack: {
    title: "DEEP STACK",
    description: "Турнир с увеличенным стартовым стеком и большим пространством для игры. Больше фишек позволяет играть глубже и принимать больше решений без давления короткого стека. Повторные и дополнительные входы увеличивают рейтинговый пул. Стартовый стек — 50 000 фишек. Дополнительный вход — 100 000 фишек.",
  },
  mystery_bounty: {
    title: "MYSTERY BOUNTY",
    description: "Bounty-формат с неизвестной наградой за нокаут. После окончания поздней регистрации формируется отдельный пул рейтинговых очков и конверты с разными наградами. Выбиваешь соперника - узнаёшь, сколько очков было спрятано в твоём конверте. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
  },
  phoenix: {
    title: "PHOENIX",
    description: "PHOENIX — премиальный рейтинговый турнир РЕРЕЙЗ.\n\nВход — 1 500 ₽. Стартовый стек — 50 000 фишек. Допускается только один повторный вход за 1 500 ₽ со стеком 50 000 фишек. Без дополнительных входов и бесплатных входов.\n\nВ PHOENIX может применяться повышенный коэффициент рейтинга за призовые места. Его значение устанавливается отдельно для каждого турнира. Стандартные 2 очка за участие не умножаются.",
  },
  crazy_pineapple: {
    title: "CRAZY PINEAPPLE",
    description: "Динамичный формат Hold’em с дополнительной картой на старте. Каждый игрок получает 3 закрытые карты вместо двух. Префлоп и флоп играются по правилам обычного Texas Hold’em, а после завершения торговли на флопе каждый оставшийся игрок обязан сбросить одну из трёх карманных карт. Терн и ривер проходят уже с двумя картами на руках, а итоговая комбинация составляется из лучших 5 доступных карт. Больше стартовых комбинаций, больше решений и больше экшена. Повторные и дополнительные входы увеличивают рейтинговый пул. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
  },
  // Product decision (see PR history): Bomb Pot is DOUBLE BOARD, not
  // single-board -- two separate flop/turn/river boards, pot split in
  // half at showdown. Only the gameplay description changed here; the
  // tournament type, rating math (still an ordinary v2 volume format,
  // see features/rating-v2.ts's VOLUME_FORMATS), late-registration
  // behavior, Sheets layout, Poker Clock integration and artwork are all
  // unchanged.
  bomb_pot: {
    title: "BOMB POT",
    description: "Турнир по Texas Hold'em со специальными Double Board Bomb Pot раздачами.\n\nНа каждом столе проводится одна раздача Bomb Pot за полный круг баттона. Полный круг определяется по фактическому составу стола; при изменении состава отсчёт уточняет дилер.\n\nВ Bomb Pot каждый игрок, получающий карты, вносит 3 BB. Обычные SB, BB и ante в этой раздаче не ставятся. Префлоп-торговли нет — после выдачи карманных карт сразу открываются две отдельные доски флопа.\n\nНачиная с флопа торговля проходит по обычным правилам Texas Hold'em. На каждой доске отдельно выкладываются тёрн и ривер.\n\nНа шоудауне половина банка разыгрывается по первой доске, половина — по второй. Если один игрок выигрывает обе доски, он забирает весь банк.\n\nЕсли у игрока меньше 3 BB, он выставляет весь оставшийся стек all-in. Main и side pots формируются по обычным правилам.\n\nОстальные раздачи — обычный Texas Hold’em.\n\nПовторные и дополнительные входы продолжают влиять на рейтинговый объём турнира по обычным правилам.",
  },
  // Title is the first Boost event's name, not the type name. "x2" in the
  // copy matches DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER; the actual math
  // always uses the tournament's stored placement_points_multiplier.
  // FREE-ROLL: ordinary Hold'em volume format; the only special rule (first
  // entry free) is a Finance fact (features/finance-export.ts), never a
  // rating one.
  free_roll: {
    title: "FREE-ROLL",
    description: "Классический фриролл по Texas Hold'em. Первый вход в турнир бесплатный для каждого игрока. Повторные и дополнительные входы оплачиваются по обычным правилам и продолжают увеличивать рейтинговый пул турнира. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
  },
  progressive_knockout: {
    title: "PROGRESSIVE KNOCKOUT",
    description: "Турнир с растущими баунти в рейтинговых очках. Размер баунти за вход и правила его распределения указаны в рейтинговых правилах конкретного турнира. При совместном нокауте доли явно фиксирует судья в журнале. Для утверждённой версии правил пул мест не ниже 20% естественного пула и одного очка за каждое рейтинговое место; рейтинг за место и участие начисляется по версии, указанной в карточке. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
  },
  omaha_holdem_mix: {
    title: "OMAHA / HOLD'EM MIX",
    description: "Смешанный турнир: первый уровень — Texas Hold'em, второй — Pot-Limit Omaha, затем форматы чередуются на каждом уровне. Перерыв не меняет порядок чередования. В Omaha каждый игрок получает 4 закрытые карты и обязан использовать ровно 2 из них вместе с ровно 3 картами доски. В Pot-Limit максимальная ставка ограничена размером банка с учётом требуемого колла. Повторные и дополнительные входы увеличивают рейтинговый пул по обычным правилам.",
  },
  boost_rating: {
    title: "RERAISE MAIN EVENT",
    description: "Специальный рейтинговый турнир РЕРЕЙЗ с повышенным коэффициентом за занятые места.\n\nВ RERAISE MAIN EVENT очки за место в рейтинговой зоне умножаются на ×2.\n\nБуст применяется только к очкам за занятое место. Стандартные +2 очка за участие не умножаются.\n\nПовторные и дополнительные входы продолжают увеличивать рейтинговый объём турнира по обычным правилам.\n\nНокаут-бонусов в этом формате нет.",
  },
};

// The one true mapping from a UI preset to what actually gets persisted --
// every create/edit write path must go through this instead of hand-rolling
// tournament_type/is_final, so is_final is never accidentally desynced from
// the selected preset.
export function presetToTournamentFields(
  preset: TournamentPreset,
): { tournament_type: TournamentType; is_final: boolean } {
  if (preset === FINAL_MONTH_PRESET) {
    return { tournament_type: "classic", is_final: true };
  }
  return { tournament_type: preset, is_final: false };
}

// Inverse mapping, for loading an existing tournament into the admin edit
// form's preset selector -- is_final is the only signal, never inferred
// from tournament_type/title/description.
export function tournamentToPreset(tournament: {
  tournament_type: TournamentType;
  is_final: boolean;
}): TournamentPreset {
  return tournament.is_final ? FINAL_MONTH_PRESET : tournament.tournament_type;
}

// Boost Rating UI default (create screen, and a tournament switched to
// boost_rating on edit). Mirrors features/tournaments.ts's server-side
// default for API callers that omit the value.
export const DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER = 2;

// Admin form input -> submitted placement_points_multiplier. Every
// type other than Boost / PHOENIX submits 1. Returns null for an invalid
// premium value (not positive / more than 2 decimals / out of numeric(5,2)
// range) so the form can show an error instead of submitting.
export function parsePlacementPointsMultiplierInput(
  tournamentType: TournamentType,
  input: string,
): number | null {
  if (tournamentType !== "boost_rating" && tournamentType !== "phoenix") return 1;
  const trimmed = input.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0 || value >= 1000) return null;
  return value;
}

// Server-side canonical normalization (features/tournaments.ts create/
// update). Other formats are stored as exactly 1; a boost_rating
// tournament without an explicit value (API callers) gets the default.
// Throws on an invalid explicit value -- never silently coerced.
export function normalizePlacementPointsMultiplier(
  tournamentType: TournamentType,
  value: number | null | undefined,
): number {
  if (tournamentType !== "boost_rating" && tournamentType !== "phoenix") return 1;
  if (value == null) return tournamentType === "boost_rating" ? DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER : 1;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric >= 1000) {
    throw new Error("Коэффициент буста должен быть положительным числом");
  }
  if (Math.abs(Math.round(numeric * 100) - numeric * 100) > 1e-9) {
    throw new Error("Коэффициент буста: не более двух знаков после запятой");
  }
  return numeric;
}
