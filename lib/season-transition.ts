import {
  resolveSeasonForCalendarDate,
  toMoscowCalendarDate,
  validateSeasonRanges,
} from "@/lib/season-resolver";
import type { SeasonFullRow } from "@/lib/repositories/season/SeasonRepository";
import type { Tournament } from "@/types/domain";

export type SeasonTransitionInput = {
  currentSeasonId: string;
  currentEndDate: string;
  next: {
    title: string;
    start_date: string;
    end_date: string | null;
  };
};

export type SeasonTransitionReassignment = {
  tournamentId: string;
  fromSeasonId: string | null;
  toSeasonId: string;
};

export type SeasonTransitionUnresolved = {
  tournamentId: string;
  title: string;
  startAt: string;
  reason: string;
};

export type SeasonTransitionPlan = {
  reassignments: SeasonTransitionReassignment[];
  unresolved: SeasonTransitionUnresolved[];
};

export type SeasonTransitionPreview = {
  seasons: SeasonFullRow[];
  plan: SeasonTransitionPlan;
};

export class SeasonTransitionRejectedError extends Error {
  constructor(public readonly unresolved: SeasonTransitionUnresolved[], message?: string) {
    super(
      message ??
        `Конфигурация оставляет ${unresolved.length} предстоящих турниров без однозначного сезона: ${unresolved
          .map((item) => `${item.title} (${item.tournamentId}, ${item.startAt})`)
          .join("; ")}`
    );
    this.name = "SeasonTransitionRejectedError";
  }
}

export function findMatchingInactiveNextSeason(
  existing: SeasonFullRow[],
  input: SeasonTransitionInput
): SeasonFullRow | undefined {
  const matching = existing.filter(
    (season) =>
      season.id !== input.currentSeasonId &&
      !season.is_active &&
      season.title === input.next.title.trim() &&
      season.start_date === input.next.start_date &&
      season.end_date === input.next.end_date
  );
  if (matching.length > 1) {
    throw new Error("Найдено несколько одинаковых будущих сезонов; операция остановлена");
  }
  return matching[0];
}
export function buildSeasonTransitionSeasons(
  existing: SeasonFullRow[],
  input: SeasonTransitionInput,
  nextId = "candidate",
  nextCreatedAt = new Date().toISOString()
): SeasonFullRow[] {
  const current = existing.find((season) => season.id === input.currentSeasonId);
  if (!current) {
    throw new Error(`Текущий сезон "${input.currentSeasonId}" не найден`);
  }
  if (!current.is_active) {
    throw new Error("Создать следующий сезон можно только для активного текущего сезона");
  }
  if (!input.currentEndDate) {
    throw new Error("Укажите дату окончания текущего сезона");
  }
  if (!input.next.title.trim() || !input.next.start_date) {
    throw new Error("Укажите название и дату начала следующего сезона");
  }

  const proposedCurrent: SeasonFullRow = {
    ...current,
    end_date: input.currentEndDate,
  };
  const next: SeasonFullRow = {
    id: nextId,
    title: input.next.title.trim(),
    start_date: input.next.start_date,
    end_date: input.next.end_date,
    is_active: false,
    created_at: nextCreatedAt,
  };
  const candidate = existing.map((season) =>
    season.id === current.id ? proposedCurrent : season
  );
  const finalSeasons =
    nextId !== "candidate" && existing.some((season) => season.id === nextId)
      ? candidate
      : [...candidate, next];
  validateSeasonRanges(finalSeasons);
  return finalSeasons;
}

export function planUpcomingSeasonAssignments(
  seasons: SeasonFullRow[],
  upcoming: Array<Pick<Tournament, "id" | "title" | "start_at" | "season_id">>
): SeasonTransitionPlan {
  const reassignments: SeasonTransitionReassignment[] = [];
  const unresolved: SeasonTransitionUnresolved[] = [];

  for (const tournament of upcoming) {
    try {
      const resolved = resolveSeasonForCalendarDate(
        toMoscowCalendarDate(tournament.start_at),
        seasons
      );
      if (tournament.season_id !== resolved.id) {
        reassignments.push({
          tournamentId: tournament.id,
          fromSeasonId: tournament.season_id,
          toSeasonId: resolved.id,
        });
      }
    } catch (error) {
      unresolved.push({
        tournamentId: tournament.id,
        title: tournament.title,
        startAt: tournament.start_at,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { reassignments, unresolved };
}

export function rejectIfSeasonTransitionUnresolved(plan: SeasonTransitionPlan): void {
  if (plan.unresolved.length > 0) {
    throw new SeasonTransitionRejectedError(plan.unresolved);
  }
}
