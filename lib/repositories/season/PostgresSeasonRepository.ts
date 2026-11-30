import "server-only";

import { eq, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { seasons, tournaments } from "@/lib/db/schema";
import {
  buildSeasonTransitionSeasons,
  planUpcomingSeasonAssignments,
  rejectIfSeasonTransitionUnresolved,
  type SeasonTransitionInput,
  type SeasonTransitionPlan,
} from "@/lib/season-transition";
import type {
  SeasonRepository,
  SeasonRow,
  SeasonFullRow,
  SeasonInsert,
  SeasonCreateInput,
  SeasonUpdateInput,
} from "./SeasonRepository";

function toFullRow(row: typeof seasons.$inferSelect): SeasonFullRow {
  return {
    id: row.id,
    title: row.title,
    start_date: row.startDate,
    end_date: row.endDate,
    is_active: row.isActive,
    created_at: row.createdAt.toISOString(),
  };
}

// Drizzle/Postgres counterpart of SupabaseSeasonRepository. Drizzle has no
// `.maybeSingle()` — `.limit(1)` + destructuring the first array element is
// the equivalent (undefined on no rows, mapped to null below). Unlike
// app-settings, no error-swallowing to replicate here: the Supabase version
// already threw on error, and Drizzle throws natively on the same failure —
// no compensation needed for this one.
export class PostgresSeasonRepository implements SeasonRepository {
  async findActive(): Promise<SeasonRow | null> {
    const [row] = await db
      .select({ id: seasons.id, title: seasons.title, is_active: seasons.isActive })
      .from(seasons)
      .where(eq(seasons.isActive, true))
      .limit(1);

    return row ?? null;
  }

  async listAll(): Promise<SeasonFullRow[]> {
    const rows = await db.select().from(seasons);
    return rows.map(toFullRow);
  }

  async create(data: SeasonInsert): Promise<void> {
    await db
      .insert(seasons)
      .values({
        id: data.id,
        title: data.title,
        startDate: data.start_date,
        endDate: data.end_date,
        isActive: data.is_active,
        createdAt: new Date(data.created_at),
      })
      .onConflictDoNothing({ target: seasons.id });
  }

  async setActive(seasonId: string, isActive: boolean): Promise<void> {
    await db.update(seasons).set({ isActive }).where(eq(seasons.id, seasonId));
  }

  async insert(data: SeasonCreateInput): Promise<SeasonFullRow> {
    const [row] = await db
      .insert(seasons)
      .values({
        title: data.title,
        startDate: data.start_date,
        endDate: data.end_date,
        isActive: data.is_active,
      })
      .returning();

    return toFullRow(row);
  }

  async update(seasonId: string, patch: SeasonUpdateInput): Promise<SeasonFullRow> {
    const [row] = await db
      .update(seasons)
      .set({
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.start_date !== undefined ? { startDate: patch.start_date } : {}),
        ...(patch.end_date !== undefined ? { endDate: patch.end_date } : {}),
      })
      .where(eq(seasons.id, seasonId))
      .returning();

    if (!row) {
      throw new Error(`Сезон "${seasonId}" не найден`);
    }

    return toFullRow(row);
  }

  async setActivePair(deactivateId: string | null, activateId: string): Promise<void> {
    await db.transaction(async (tx) => {
      if (deactivateId) {
        await tx.update(seasons).set({ isActive: false }).where(eq(seasons.id, deactivateId));
      }
      await tx.update(seasons).set({ isActive: true }).where(eq(seasons.id, activateId));
    });
  }

  async createNextSeason(
    input: SeasonTransitionInput
  ): Promise<{ season: SeasonFullRow; plan: SeasonTransitionPlan }> {
    return db.transaction(async (tx) => {
      // Serialize season transitions and lock every non-completed tournament
      // before calculating assignments. The table locks also prevent a
      // concurrent season/tournament write from creating a row after the
      // candidate was validated but before the transaction commits. A retry
      // therefore sees the committed next season and becomes an idempotent
      // no-op instead of inserting a duplicate range.
      await tx.execute(sql`lock table ${seasons} in share row exclusive mode`);
      await tx.execute(sql`lock table ${tournaments} in share row exclusive mode`);
      const lockedSeasons = await tx.select().from(seasons).for("update");
      const existing = lockedSeasons.map(toFullRow);
      const current = existing.find((season) => season.id === input.currentSeasonId);
      if (!current) throw new Error(`Текущий сезон "${input.currentSeasonId}" не найден`);

      const matchingNext = existing.filter(
        (season) =>
          season.id !== current.id &&
          !season.is_active &&
          season.title === input.next.title.trim() &&
          season.start_date === input.next.start_date &&
          season.end_date === input.next.end_date
      );
      if (matchingNext.length > 1) {
        throw new Error("Найдено несколько одинаковых будущих сезонов; операция остановлена");
      }

      const existingNext = matchingNext[0];
      const candidateSeasons = buildSeasonTransitionSeasons(
        existing,
        input,
        existingNext?.id ?? "candidate",
        existingNext?.created_at
      );
      const upcomingRows = await tx
        .select()
        .from(tournaments)
        .where(ne(tournaments.status, "completed"))
        .for("update");
      const plan = planUpcomingSeasonAssignments(
        candidateSeasons,
        upcomingRows.map((row) => ({
          id: row.id,
          title: row.title,
          start_at: row.startAt.toISOString(),
          season_id: row.seasonId,
        }))
      );
      rejectIfSeasonTransitionUnresolved(plan);

      if (current.end_date !== input.currentEndDate) {
        await tx
          .update(seasons)
          .set({ endDate: input.currentEndDate })
          .where(eq(seasons.id, input.currentSeasonId));
      }

      let season: SeasonFullRow;
      if (existingNext) {
        season = existingNext;
      } else {
        const [inserted] = await tx
          .insert(seasons)
          .values({
            title: input.next.title.trim(),
            startDate: input.next.start_date,
            endDate: input.next.end_date,
            isActive: false,
          })
          .returning();
        if (!inserted) throw new Error("Не удалось создать следующий сезон");
        season = toFullRow(inserted);
      }

      const targetId = season.id;
      for (const reassignment of plan.reassignments) {
        await tx
          .update(tournaments)
          .set({
            seasonId: reassignment.toSeasonId === "candidate" ? targetId : reassignment.toSeasonId,
          })
          .where(eq(tournaments.id, reassignment.tournamentId));
      }

      return {
        season,
        plan: {
          ...plan,
          reassignments: plan.reassignments.map((item) => ({
            ...item,
            toSeasonId: item.toSeasonId === "candidate" ? targetId : item.toSeasonId,
          })),
        },
      };
    }, { isolationLevel: "serializable" });
  }
}
