import { describe, expect, it } from "vitest";
import { createWrappedStories, type WrappedData } from "@/components/wrapped/wrapped-stories";

function profile(overrides: Partial<WrappedData> = {}): WrappedData {
  return {
    player: { id: "p", displayName: "Игрок", username: "player", avatarUrl: null }, hasHistory: true,
    tournaments: 8, wins: 2, topThree: 5, winRate: 25, ratingPoints: 140, firstTournament: "5 января",
    favoriteFormat: { name: "Классика", count: 5 }, strongestFormat: { name: "Бомб-пот", wins: 1, played: 3, rate: 33 },
    formatsPlayed: 3, formatsWon: 2, mostActiveMonth: { name: "июле", count: 4 }, formatWins: [{ format: "Классика", count: 2 }],
    achievements: [{ code: "headhunter", name: "Headhunter", completedAt: "2026-04-04T10:00:00Z" }],
    comparisons: [{ key: "wins", title: "По победам", detail: "перцентиль 72% среди игроков с 5+ турнирами (группа: 11; равные делят место)" }],
    bestResults: [{ title: "Клубный турнир", date: "5 января", place: 1 }],
    ...overrides,
  };
}

describe("adaptive Wrapped story catalogue", () => {
  it("uses a separate welcome for a player with no eligible history", () => {
    const stories = createWrappedStories(profile({ hasHistory: false, tournaments: 0, wins: 0, topThree: 0, bestResults: [], comparisons: [] }));
    expect(stories.map((story) => story.id)).toEqual(["welcome", "invite"]);
    expect(stories.some((story) => story.value === "0")).toBe(false);
  });

  it("keeps a one-tournament player concise and never invents comparison stories", () => {
    const stories = createWrappedStories(profile({ tournaments: 1, wins: 0, topThree: 1, comparisons: [], favoriteFormat: { name: "Фриролл", count: 1 }, strongestFormat: null, formatsPlayed: 1, formatsWon: 0, achievements: [], formatWins: [] }));
    expect(stories.map((story) => story.id)).toEqual(["intro", "first", "scale", "best", "points", "favorite", "month", "outro"]);
    expect(stories.some((story) => story.id === "club" || story.id === "strongest" || story.id === "top3")).toBe(false);
    expect(stories.find((story) => story.id === "scale")?.body).toBe("1 турнир за год");
    expect(stories.some((story) => story.id === "wins")).toBe(false);
  });

  it("includes real comparisons and wins for a richer profile, within the 14-story catalogue", () => {
    const stories = createWrappedStories(profile());
    expect(stories.map((story) => story.id)).toContain("wins");
    expect(stories.map((story) => story.id)).toContain("club");
    expect(stories.map((story) => story.id)).toContain("trophies");
    expect(stories.length).toBeLessThanOrEqual(14);
  });

  it("omits a strongest-format story when it repeats the favorite format", () => {
    const stories = createWrappedStories(profile({ strongestFormat: { name: "Классика", wins: 3, played: 5, rate: 60 } }));
    expect(stories.map((story) => story.id)).not.toContain("strongest");
  });

  it("does not present a zero-win format as a success", () => {
    const stories = createWrappedStories(profile({ strongestFormat: { name: "Феникс", wins: 0, played: 3, rate: 0 } }));
    expect(stories.map((story) => story.id)).not.toContain("strongest");
  });

  it("keeps achievement awards tied to the stored catalog names", () => {
    const stories = createWrappedStories(profile({ achievements: [
      { code: "first_win", name: "Первая победа", completedAt: "2026-01-01T00:00:00Z" },
      { code: "unknown", name: "", completedAt: "2026-01-02T00:00:00Z" },
    ] }));
    expect(stories.find((story) => story.id === "trophies")?.body).toBe("Первая победа");
  });

  it("uses correct Russian forms for 2, 5 and 21 tournaments", () => {
    const two = createWrappedStories(profile({ tournaments: 2, wins: 2 }));
    expect(two.find((story) => story.id === "scale")?.body).toBe("2 турнира за год");
    expect(two.find((story) => story.id === "wins")?.body).toBe("2 победы в турнирах");
    expect(two.find((story) => story.id === "outro")?.body).toBe("2 турнира · 2 победы");
    expect(createWrappedStories(profile({ tournaments: 5 })).find((story) => story.id === "scale")?.body).toBe("5 турниров за год");
    expect(createWrappedStories(profile({ tournaments: 21 })).find((story) => story.id === "scale")?.body).toBe("21 турнир за год");
  });
});
