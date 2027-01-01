import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ACHIEVEMENT_VISUAL_KEY } from "@/config/achievements";
import { DEFAULT_ACHIEVEMENT_VISUALS, resolveAchievementAssetUrl } from "@/config/achievement-visuals";

const awards = [
  [ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_CHAMPION, "champion.webp"],
  [ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_LAUREATE, "laureate.webp"],
  [ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_AMBASSADOR, "ambassador.webp"],
  [ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_TEAM, "team.webp"],
] as const;

describe("RERAISE AWARDS 2026 artwork", () => {
  it("ships four unique 1024px transparent WebP assets and keeps all variants on the original artwork", async () => {
    const hashes = new Set<string>();

    for (const [key, file] of awards) {
      const path = join(process.cwd(), "public", "awards", "2026", file);
      const source = await readFile(path);
      const metadata = await sharp(source).metadata();
      expect(metadata.format, file).toBe("webp");
      expect([metadata.width, metadata.height], file).toEqual([1024, 1024]);
      expect(metadata.hasAlpha, file).toBe(true);
      hashes.add(createHash("sha256").update(source).digest("hex"));

      const url = DEFAULT_ACHIEVEMENT_VISUALS[key];
      expect(url).toBe(`/awards/2026/${file}`);
      expect(resolveAchievementAssetUrl(url, "thumbnail")).toBe(url);
      expect(resolveAchievementAssetUrl(url, "medium")).toBe(url);
    }

    expect(hashes.size).toBe(awards.length);
  });
});
