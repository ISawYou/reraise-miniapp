import { NextResponse } from "next/server";
import {
  createTournament,
  getAdminNotificationTournaments,
  getOpenTournaments,
} from "@/features/tournaments";
import { NoSeasonForDateError, AmbiguousSeasonError } from "@/lib/season-resolver";
import { tournamentRepository } from "@/lib/repositories";
import type { TournamentScoringRulesVersion, TournamentType } from "@/types/domain";
import { assertServerActorRole, ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";
import { getDefaultNewTournamentScoringRulesVersion, isBountyRebalanceEnabled } from "@/lib/rating-scoring-rules";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope");

    if (scope === "scoring-rules") {
      await assertServerActorRole(["admin", "operator"]);
      return NextResponse.json({ enabled: isBountyRebalanceEnabled() });
    }

    const tournaments =
      scope === "manage"
        ? await tournamentRepository.listByStatuses(["open", "completed"])
        : scope === "all"
          ? await getAdminNotificationTournaments()
          : await getOpenTournaments();

    return NextResponse.json({ tournaments });
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: error.message }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Не удалось загрузить турниры",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      title: string;
      description: string;
      location: string;
      start_at: string;
      max_players: number;
      tournament_type?: TournamentType;
      // Phoenix Rating Guarantee (spec §15) -- only meaningful for
      // tournament_type "phoenix", but not rejected for other types (same
      // "not DB-constrained to it" approach as the schema check).
      starting_stack?: number | null;
      late_registration_ends_at?: string | null;
      rating_guarantee?: number | null;
      // Boost Rating placement multiplier -- kept only for boost_rating
      // (default 2 when absent), normalized to 1 for every other type.
      placement_points_multiplier?: number | null;
      // Optional override. Omission uses the canonical server default for
      // the selected format; stored versions on existing tournaments never change.
      scoring_rules_version?: TournamentScoringRulesVersion;
      // "Финал месяца" preset (config/tournament-presets.ts) always submits
      // tournament_type "classic" + is_final true from the admin UI.
      // Absent is treated as false.
      is_final?: boolean;
      registration_mode?: "public" | "invite_only";
      rating_enabled?: boolean;
      max_reentries?: number | null;
      reentry_fee_rub?: number | null;
    };

    if (body.scoring_rules_version !== undefined && body.scoring_rules_version !== "current" && body.scoring_rules_version !== "bounty_rebalance_v1") {
      return NextResponse.json({ error: "Неизвестная версия рейтинговых правил" }, { status: 400 });
    }
    const tournamentType = body.tournament_type ?? "classic";
    const scoringRulesVersion = body.scoring_rules_version ?? getDefaultNewTournamentScoringRulesVersion(tournamentType);
    if (scoringRulesVersion === "bounty_rebalance_v1") {
      // An administrator may explicitly choose the opt-out/version. The
      // server-applied default for an ordinary staff create is not a
      // privilege escalation and keeps the existing create authorization.
      if (body.scoring_rules_version !== undefined) await assertServerActorRole(["admin"]);
      if (!isBountyRebalanceEnabled()) {
        return NextResponse.json({ error: "Новая версия рейтинга отключена для новых турниров" }, { status: 409 });
      }
    }

    let tournament;
    try {
      // Season is resolved from body.start_at (Europe/Moscow calendar
      // date), NOT the currently active season -- see
      // features/tournaments.ts::createTournament /
      // features/seasons.ts::resolveSeasonForTournamentDate, the one
      // canonical resolution.
      tournament = await createTournament({
        title: body.title,
        description: body.description,
        location: body.location,
        start_at: body.start_at,
        max_players: body.max_players,
        tournament_type: tournamentType,
        starting_stack: body.starting_stack,
        late_registration_ends_at: body.late_registration_ends_at,
        rating_guarantee: body.rating_guarantee ?? null,
        placement_points_multiplier: body.placement_points_multiplier ?? null,
        scoring_rules_version: scoringRulesVersion,
        is_final: body.is_final ?? false,
        registration_mode: body.registration_mode ?? "public",
        rating_enabled: body.rating_enabled,
        max_reentries: body.max_reentries,
        reentry_fee_rub: body.reentry_fee_rub,
      });
    } catch (err) {
      if (err instanceof NoSeasonForDateError || err instanceof AmbiguousSeasonError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      return NextResponse.json(
        {
          error: `Не удалось создать турнир: ${
            err instanceof Error ? err.message : String(err)
          }`,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({ tournament });
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: error.message }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Не удалось создать турнир",
      },
      { status: 500 }
    );
  }
}
