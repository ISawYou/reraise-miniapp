import { describe, expect, it } from "vitest";
import {
  buildSeasonTransitionSeasons,
  planUpcomingSeasonAssignments,
  rejectIfSeasonTransitionUnresolved,
  SeasonTransitionRejectedError,
} from "@/lib/season-transition";

const baseSeason = {
  id: "fall",
  title: "Fall 2026",
  start_date: "2026-09-01",
  end_date: null,
  is_active: true,
  created_at: "2026-09-01T00:00:00.000Z",
};

const input = {
  currentSeasonId: "fall",
  currentEndDate: "2026-11-30",
  next: {
    title: "WINTER 2026/27",
    start_date: "2026-12-01",
    end_date: "2027-02-28",
  },
};

describe("season transition candidate", () => {
  it("validates the final 30 November / 1 December configuration", () => {
    const seasons = buildSeasonTransitionSeasons([baseSeason], input);
    expect(seasons.map(({ title, start_date, end_date, is_active }) => ({ title, start_date, end_date, is_active }))).toEqual([
      { title: "Fall 2026", start_date: "2026-09-01", end_date: "2026-11-30", is_active: true },
      { title: "WINTER 2026/27", start_date: "2026-12-01", end_date: "2027-02-28", is_active: false },
    ]);
  });

  it("rejects an overlap in the final candidate", () => {
    expect(() =>
      buildSeasonTransitionSeasons([baseSeason], {
        ...input,
        next: { ...input.next, start_date: "2026-11-30" },
      })
    ).toThrow();
  });

  it("reports an unresolved upcoming tournament with title, id and date", () => {
    const seasons = buildSeasonTransitionSeasons([baseSeason], input);
    const plan = planUpcomingSeasonAssignments(seasons, [
      {
        id: "t-december",
        title: "December tournament",
        start_at: "2027-03-01T16:00:00.000Z",
        season_id: null,
      },
    ]);

    expect(plan.reassignments).toHaveLength(0);
    expect(plan.unresolved[0]).toMatchObject({
      tournamentId: "t-december",
      title: "December tournament",
      startAt: "2027-03-01T16:00:00.000Z",
    });
    expect(() => rejectIfSeasonTransitionUnresolved(plan)).toThrow(SeasonTransitionRejectedError);
  });

  it("leaves completed rows outside the plan and resolves a future row", () => {
    const seasons = buildSeasonTransitionSeasons([baseSeason], input);
    const plan = planUpcomingSeasonAssignments(seasons, [
      {
        id: "t-december",
        title: "December tournament",
        start_at: "2026-12-15T16:00:00.000Z",
        season_id: null,
      },
    ]);
    expect(plan.reassignments).toEqual([
      { tournamentId: "t-december", fromSeasonId: null, toSeasonId: "candidate" },
    ]);
  });

  it("supports an idempotent retry against the already-created next season", () => {
    const existingNext = {
      id: "winter",
      title: input.next.title,
      start_date: input.next.start_date,
      end_date: input.next.end_date,
      is_active: false,
      created_at: "2026-12-01T00:00:00.000Z",
    };
    const seasons = buildSeasonTransitionSeasons([baseSeason, existingNext], input, "winter", existingNext.created_at);
    expect(seasons).toHaveLength(2);
    expect(seasons.find((season) => season.id === "fall")?.end_date).toBe("2026-11-30");
  });
});
