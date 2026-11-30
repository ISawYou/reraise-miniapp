import { beforeEach, describe, expect, it, vi } from "vitest";

const seasonRepository = { listAll: vi.fn() };
const tournamentRepository = { listExcludingStatus: vi.fn() };

vi.mock("@/lib/repositories", () => ({ seasonRepository, tournamentRepository }));

const { previewNextSeason } = await import("@/features/seasons");

const current = {
  id: "fall",
  title: "Fall 2026",
  start_date: "2026-09-01",
  end_date: null,
  is_active: true,
  created_at: "2026-09-01T00:00:00.000Z",
};
const next = {
  id: "winter",
  title: "WINTER 2026/27",
  start_date: "2026-12-01",
  end_date: "2027-02-28",
  is_active: false,
  created_at: "2026-12-01T00:00:00.000Z",
};
const input = {
  currentSeasonId: "fall",
  currentEndDate: "2026-11-30",
  next: { title: next.title, start_date: next.start_date, end_date: next.end_date },
};

beforeEach(() => {
  seasonRepository.listAll.mockReset();
  tournamentRepository.listExcludingStatus.mockReset().mockResolvedValue([]);
});

describe("previewNextSeason retry", () => {
  it("accepts the same preview after an identical Winter already exists", async () => {
    seasonRepository.listAll.mockResolvedValue([current, next]);

    const preview = await previewNextSeason(input);

    expect(preview.seasons).toHaveLength(2);
    expect(preview.seasons.find((season) => season.id === "winter")).toMatchObject(next);
    expect(preview.plan.unresolved).toEqual([]);
  });
});
