import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildAchievementDisplayModel,
  LEGENDARY_SORT_PRIORITY,
  resolveFeaturedAchievements,
  TIER_LABELS,
  TIER_SORT_PRIORITY,
  validateFeaturedAchievementKeys,
} from "@/lib/achievement-display";
import { ACHIEVEMENTS_CATALOG } from "@/config/achievements";

describe("achievement display model", () => {
  it("groups the catalog into exactly 8 tiered cards and 4 Legendary cards", () => {
    const model = buildAchievementDisplayModel([]);
    expect(model.families).toHaveLength(8);
    expect(model.legendary).toHaveLength(4);
    expect(model.families.every((family) => family.tiers.length === 4)).toBe(true);
  });

  it("keeps the canonical four targets for every progression family", () => {
    const targets = Object.fromEntries(
      ["in_game", "triumphator", "player_path", "itm", "community", "terminator", "boss_hunter", "streak"]
        .map((family) => [
          family,
          ACHIEVEMENTS_CATALOG.filter((item) => "family" in item && item.family === family)
            .map((item) => "target" in item ? item.target : null),
        ]),
    );
    expect(targets).toEqual({
      in_game: [1, 10, 25, 100],
      triumphator: [1, 10, 25, 100],
      player_path: [100, 1000, 2500, 10000],
      itm: [1, 10, 25, 100],
      community: [1, 5, 10, 25],
      terminator: [10, 50, 100, 250],
      boss_hunter: [5, 25, 50, 100],
      streak: [3, 5, 10, 20],
    });
  });

  it("resolves current and next tier from permanent completion rows", () => {
    const model = buildAchievementDisplayModel([
      { achievement_code: "first_tournament", current_value: 1, completed_at: "2020-01-01" },
      { achievement_code: "ten_tournaments", current_value: 10, completed_at: "2020-02-01" },
      { achievement_code: "twenty_five_tournaments", current_value: 17, completed_at: null },
    ]);
    const card = model.families.find((family) => family.family === "in_game")!;
    expect(card.currentTier).toBe("silver");
    expect(card.nextTier).toBe("gold");
    expect(card.currentValue).toBe(17);
    expect(card.maxLevel).toBe(false);
  });

  it("marks Platinum as max level -- internal tier value is unaffected by the Diamond rebrand", () => {
    const model = buildAchievementDisplayModel([
      { achievement_code: "first_itm", current_value: 1, completed_at: "1" },
      { achievement_code: "ten_itm", current_value: 10, completed_at: "2" },
      { achievement_code: "twenty_five_itm", current_value: 25, completed_at: "3" },
      { achievement_code: "hundred_itm", current_value: 100, completed_at: "4" },
    ]);
    expect(model.families.find((family) => family.family === "itm")).toMatchObject({
      currentTier: "platinum",
      nextTier: null,
      maxLevel: true,
    });
  });

  it("the internal 'platinum' tier publicly renders as 'Алмаз' end-to-end (via the real display model, not just the raw dictionary)", () => {
    const model = buildAchievementDisplayModel([
      { achievement_code: "first_itm", current_value: 1, completed_at: "1" },
      { achievement_code: "ten_itm", current_value: 10, completed_at: "2" },
      { achievement_code: "twenty_five_itm", current_value: 25, completed_at: "3" },
      { achievement_code: "hundred_itm", current_value: 100, completed_at: "4" },
    ]);
    expect(model.families.find((family) => family.family === "itm")?.currentTierLabel).toBe("Алмаз");
  });

  it("TIER_LABELS is the one canonical public-name mapping -- Russian names, internal keys unchanged", () => {
    expect(TIER_LABELS).toEqual({
      bronze: "Бронза",
      silver: "Серебро",
      gold: "Золото",
      platinum: "Алмаз",
    });
  });

  it("TIER_SORT_PRIORITY + LEGENDARY_SORT_PRIORITY preserve the public prestige order Легендарная -> Алмаз -> Золото -> Серебро -> Бронза", () => {
    expect(TIER_SORT_PRIORITY.bronze).toBeLessThan(TIER_SORT_PRIORITY.silver);
    expect(TIER_SORT_PRIORITY.silver).toBeLessThan(TIER_SORT_PRIORITY.gold);
    expect(TIER_SORT_PRIORITY.gold).toBeLessThan(TIER_SORT_PRIORITY.platinum);
    expect(TIER_SORT_PRIORITY.platinum).toBeLessThan(LEGENDARY_SORT_PRIORITY);

    // The exact ordering a "sort descending by priority" consumer (e.g. the
    // profile page's featured-achievements preview) produces, expressed as
    // public labels -- this is what actually appears on screen.
    const entries: Array<{ label: string; priority: number }> = [
      { label: TIER_LABELS.bronze, priority: TIER_SORT_PRIORITY.bronze },
      { label: TIER_LABELS.silver, priority: TIER_SORT_PRIORITY.silver },
      { label: TIER_LABELS.gold, priority: TIER_SORT_PRIORITY.gold },
      { label: TIER_LABELS.platinum, priority: TIER_SORT_PRIORITY.platinum },
      { label: "Легендарная", priority: LEGENDARY_SORT_PRIORITY },
    ];
    const shuffled = [entries[2], entries[4], entries[0], entries[3], entries[1]];
    const sorted = [...shuffled].sort((a, b) => b.priority - a.priority).map((e) => e.label);
    expect(sorted).toEqual(["Легендарная", "Алмаз", "Золото", "Серебро", "Бронза"]);
  });

  it("no user-visible 'Platinum'/'Платина'/raw 'Legendary' text remains on any achievement surface", () => {
    const filesToCheck = [
      "lib/achievement-display.ts",
      "app/players/[id]/achievements/page.tsx",
      "app/players/[id]/page.tsx",
      "app/admin/achievements/page.tsx",
      "features/club-activity.ts",
    ];
    for (const relativePath of filesToCheck) {
      const source = readFileSync(join(process.cwd(), relativePath), "utf8");
      // Capitalized English "Platinum"/"Legendary" or the old Cyrillic
      // "Платина" would only ever appear here as display text -- the
      // internal identifiers are always lowercase ("platinum", "legendary").
      expect(source, relativePath).not.toMatch(/\bPlatinum\b/);
      expect(source, relativePath).not.toMatch(/Платина/);
      expect(source, relativePath).not.toMatch(/\bLegendary\b/);
    }

    // config/achievements.ts legitimately keeps the internal ACHIEVEMENT_TIER
    // /ACHIEVEMENT_FRAME_KEY "platinum" values and PLATINUM identifiers --
    // only the three user-visible `name` fields that used to read
    // "...: Платина" are checked here.
    const catalogSource = readFileSync(join(process.cwd(), "config/achievements.ts"), "utf8");
    expect(catalogSource).not.toMatch(/Платина/);
    expect(catalogSource).toContain("Terminator: Алмаз");
    expect(catalogSource).toContain("Boss Hunter: Алмаз");
    expect(catalogSource).toContain("Tournament Streak: Алмаз");
  });

  it("keeps hidden Legendary secret until earned", () => {
    const locked = buildAchievementDisplayModel([]).legendary.find((item) => item.code === "royal_flush")!;
    const unlocked = buildAchievementDisplayModel([
      { achievement_code: "royal_flush", current_value: 1, completed_at: "2020-01-01" },
    ]).legendary.find((item) => item.code === "royal_flush")!;
    expect(locked.name).toBe("Секретное достижение");
    expect(locked.description).not.toMatch(/Роял/i);
    expect(unlocked.name).toBe("Флеш Рояль");
    expect(unlocked.earned).toBe(true);
  });

  it("accepts at most three earned featured achievements", () => {
    const rows = [
      { achievement_code: "first_tournament", current_value: 1, completed_at: "1" },
      { achievement_code: "first_win", current_value: 1, completed_at: "2" },
      { achievement_code: "first_itm", current_value: 1, completed_at: "3" },
    ];
    expect(validateFeaturedAchievementKeys(rows, ["in_game", "triumphator", "itm"]))
      .toEqual(["in_game", "triumphator", "itm"]);
    expect(() => validateFeaturedAchievementKeys(rows, ["in_game", "triumphator", "itm", "community"]))
      .toThrow(/трёх/);
    expect(() => validateFeaturedAchievementKeys(rows, ["community"])).toThrow();
  });

  it("resolves a selected family to its current earned tier", () => {
    const rows = [
      { achievement_code: "first_tournament", current_value: 1, completed_at: "1" },
      { achievement_code: "ten_tournaments", current_value: 10, completed_at: "2" },
    ];
    const [selected] = resolveFeaturedAchievements(rows, ["in_game"]);
    expect(selected).toMatchObject({ key: "in_game", tier: "silver" });
    const family = buildAchievementDisplayModel(rows).families.find((card) => card.family === "in_game");
    expect(family?.tiers[1]).toMatchObject({ tier: "silver", completedAt: "2", earned: true });
  });

  it("shows the annual collectible only after it is earned and permits it in the existing showcase", () => {
    expect(buildAchievementDisplayModel([]).collectibles).toEqual([]);
    const earnedRows = [{ achievement_code: "reraise_2026", current_value: 1, completed_at: "2026-12-28T12:00:00.000Z" }];
    expect(buildAchievementDisplayModel(earnedRows).collectibles).toMatchObject([{ code: "reraise_2026", name: "РЕРЕЙЗ 2026", completedAt: "2026-12-28T12:00:00.000Z" }]);
    expect(validateFeaturedAchievementKeys(earnedRows, ["reraise_2026"])).toEqual(["reraise_2026"]);
    expect(resolveFeaturedAchievements(earnedRows, ["reraise_2026"])).toMatchObject([{ key: "reraise_2026", name: "РЕРЕЙЗ 2026" }]);
  });
});
