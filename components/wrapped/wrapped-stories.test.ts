import { describe, expect, it } from "vitest";
import { createWrappedStories, type WrappedData } from "@/components/wrapped/wrapped-stories";

function profile(overrides: Partial<WrappedData> = {}): WrappedData {
  return {
    player: { id: "p", displayName: "Игрок", username: "player", avatarUrl: null }, hasHistory: true,
    tournaments: 8, wins: 2, topThree: 5, winRate: 25, ratingPoints: 140, firstTournament: "5 января",
    favoriteFormat: { name: "Классика", count: 5 }, strongestFormat: { name: "Бомб-пот", wins: 1, played: 3, rate: 33 },
    formatsPlayed: 3, formatsWon: 2, mostActiveMonth: { name: "июле", count: 4 }, formatWins: [{ format: "Классика", count: 2 }],
    formatActivity: [{ type: "classic", slug: "classic", name: "Классический", played: 5, wins: 2 }, { type: "bounty", slug: "bounty", name: "Баунти", played: 3, wins: 1 }],
    activityByMonth: Array.from({ length: 12 }, (_, i) => ({ name: String(i), count: i === 6 ? 4 : 0 })),
    achievements: [{ code: "headhunter", name: "Headhunter", description: "Выбивай игроков", visualKey: "headhunter", tier: null, completedAt: "2026-04-04T10:00:00Z" }],
    recognition: { metric: "wins", title: "В числе лучших", value: "ТОП-5", body: "Делишь 4-е место: 5 побед за год. Вместе с тобой — ещё одним игроком.", rank: 4, tiedPlayers: 2, count: 5 },
    firstTournamentDetails: { tournamentId: "first", title: "Клубный турнир", date: "5 января", place: 1, formatType: "classic", formatName: "Классический" },
    bestResults: [{ tournamentId: "first", title: "Клубный турнир", date: "5 января", place: 1, formatType: "classic", formatName: "Классический" }],
    previewTrophies: [],
    ...overrides,
  };
}

describe("adaptive Wrapped story catalogue", () => {
  it("uses a separate welcome for a player with no eligible history", () => {
    const stories = createWrappedStories(profile({ hasHistory: false, tournaments: 0, wins: 0, topThree: 0, bestResults: [], recognition: null }));
    expect(stories.map((story) => story.id)).toEqual(["welcome", "invite"]);
    expect(stories.some((story) => story.value === "0")).toBe(false);
  });

  it("keeps a one-tournament player concise and never invents comparison stories", () => {
    const stories = createWrappedStories(profile({ tournaments: 1, wins: 0, topThree: 1, recognition: null, favoriteFormat: { name: "Фриролл", count: 1 }, strongestFormat: null, formatsPlayed: 1, formatsWon: 0, mostActiveMonth: { name: "декабре", count: 1 }, formatActivity: [{ type: "free_roll", slug: "free-roll", name: "Фриролл", played: 1, wins: 0 }], achievements: [], formatWins: [] }));
    expect(stories.map((story) => story.id)).toEqual(["intro", "first", "scale", "outro"]);
    expect(stories.some((story) => story.id === "recognition" || story.id === "strongest" || story.id === "top3")).toBe(false);
    expect(stories.find((story) => story.id === "scale")?.body).toBe("1 турнир за год");
    expect(stories.some((story) => story.id === "wins")).toBe(false);
  });

  it("includes a source-backed recognition card for a richer profile", () => {
    const stories = createWrappedStories(profile());
    expect(stories.map((story) => story.id)).toContain("wins");
    expect(stories.map((story) => story.id)).toContain("recognition");
    expect(stories.map((story) => story.id)).toContain("achievements");
    expect(stories.length).toBeLessThanOrEqual(15);
    expect(stories.find((story) => story.id === "recognition")).toMatchObject({
      title: "В числе лучших",
      value: "ТОП-5",
      body: "Делишь 4-е место: 5 побед за год. Вместе с тобой — ещё одним игроком.",
    });
    expect(stories.find((story) => story.id === "formats")?.title).toBe("Ты попробовал 2 формата");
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
      { code: "first_win", name: "Первая победа", description: "Победи в турнире", visualKey: "triumphator", tier: null, completedAt: "2026-01-01T00:00:00Z" },
      { code: "unknown", name: "", description: "", visualKey: null, tier: null, completedAt: "2026-01-02T00:00:00Z" },
    ] }));
    expect(stories.find((story) => story.id === "achievements")?.title).toContain("2");
  });

  it("uses correct Russian forms for 2, 5 and 21 tournaments", () => {
    const two = createWrappedStories(profile({ tournaments: 2, wins: 2, topThree: 2 }));
    expect(two.find((story) => story.id === "scale")?.body).toBe("2 турнира за год");
    expect(two.find((story) => story.id === "wins")?.body).toBe("2 победы в турнирах");
    expect(two.find((story) => story.id === "outro")?.body).toBe("2 турнира · 2 раза в тройке");
    expect(createWrappedStories(profile({ tournaments: 5 })).find((story) => story.id === "scale")?.body).toBe("5 турниров за год");
    expect(createWrappedStories(profile({ tournaments: 21 })).find((story) => story.id === "scale")?.body).toBe("21 турнир за год");
  });

  it("uses correct forms for formats and achievements and keeps the full count visible", () => {
    const stories = createWrappedStories(profile({
      formatsPlayed: 7,
      formatsWon: 5,
      formatActivity: Array.from({ length: 7 }, (_, index) => ({ type: `f${index}`, slug: null, name: `Формат ${index + 1}`, played: 1, wins: index < 5 ? 1 : 0 })),
      achievements: Array.from({ length: 8 }, (_, index) => ({ code: `a${index}`, name: `Достижение ${index + 1}`, description: "Описание", visualKey: null, tier: null, completedAt: "2026-01-01T00:00:00Z" })),
    }));
    expect(stories.find((story) => story.id === "formats")?.title).toBe("Ты попробовал 7 форматов");
    expect(stories.find((story) => story.id === "formats")?.body).toBe("Победы пришли в 5 форматов.");
    expect(stories.find((story) => story.id === "achievements")?.title).toBe("8 глав в коллекции");
  });

  it("does not add extra statistic stories for a two-tournament player", () => {
    const stories = createWrappedStories(profile({
      tournaments: 2,
      wins: 0,
      topThree: 1,
      recognition: null,
      favoriteFormat: { name: "Классический", count: 2 },
      mostActiveMonth: { name: "январе", count: 1 },
      strongestFormat: null,
      formatActivity: [{ type: "classic", slug: "classic", name: "Классический", played: 2, wins: 0 }],
      achievements: [],
    }));
    expect(stories.map((story) => story.id)).toEqual(["intro", "first", "scale", "favorite", "outro"]);
    expect(stories.find((story) => story.id === "wins")).toBeUndefined();
  });
});
