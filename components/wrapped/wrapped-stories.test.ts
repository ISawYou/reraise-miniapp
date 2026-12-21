import { describe, expect, it } from "vitest";
import { createWrappedStories, type WrappedData } from "@/components/wrapped/wrapped-stories";

function profile(overrides: Partial<WrappedData> = {}): WrappedData {
  return {
    player: { id: "p", displayName: "Игрок", username: "player", avatarUrl: null }, hasHistory: true,
    tournaments: 8, wins: 2, topThree: 5, winRate: 25, ratingPoints: 140, firstTournament: "5 января",
    favoriteFormat: { name: "Классика", count: 5 }, strongestFormat: { name: "Бомб-пот", wins: 1, played: 3, rate: 33 },
    formatsPlayed: 3, formatsWon: 2, mostActiveMonth: { name: "июле", count: 4 }, earnedTrophies: [{ format: "Классика", count: 2 }],
    achievements: [{ code: "headhunter", completedAt: "2026-04-04T10:00:00Z" }],
    comparisons: [{ key: "wins", title: "По победам", detail: "впереди 72% клуба" }],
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
    const stories = createWrappedStories(profile({ tournaments: 1, wins: 0, topThree: 1, comparisons: [], favoriteFormat: { name: "Фриролл", count: 1 }, strongestFormat: null, formatsPlayed: 1, formatsWon: 0, achievements: [], earnedTrophies: [] }));
    expect(stories.map((story) => story.id)).toEqual(["intro", "first", "scale", "best", "points", "favorite", "month", "outro"]);
    expect(stories.some((story) => story.id === "club" || story.id === "strongest" || story.id === "top3")).toBe(false);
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
});
