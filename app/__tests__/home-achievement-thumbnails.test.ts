// Home and the profile identity card use thumbnails for small collectible
// icons. Full achievement detail/editor call sites keep original artwork.
// Every other AchievementVisual call site
// (profile, achievements list/detail, admin editor) must keep rendering
// full-resolution originals -- this was never meant to be a global switch.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

describe("AchievementVisual thumbnail usage -- compact identity surfaces", () => {
  it("Home's featured-achievement call site opts into thumbnail mode", () => {
    const source = read("app/page.tsx");
    const callSites = source.match(/<AchievementVisual[^/]*\/>/g) ?? [];
    expect(callSites.length).toBeGreaterThan(0);
    for (const callSite of callSites) {
      expect(callSite).toContain('assetVariant="thumbnail"');
    }
  });

  it("uses thumbnails only for the compact profile showcase, not the editor or detail pages", () => {
    const profileSource = read("app/players/[id]/page.tsx");
    const profileCallSites = profileSource.match(/<AchievementVisual[^/]*\/>/g) ?? [];
    expect(profileCallSites).toHaveLength(2);
    expect(profileCallSites.find((callSite) => callSite.includes('className="h-9 w-9'))
      ).toContain('assetVariant="thumbnail"');
    expect(profileCallSites.find((callSite) => callSite.includes('className="h-12 w-12'))
      ).not.toContain('assetVariant="thumbnail"');

    const otherFiles = [
      "app/players/[id]/achievements/page.tsx",
      "app/admin/achievements/page.tsx",
    ];

    for (const file of otherFiles) {
      const source = read(file);
      expect(source, `${file} unexpectedly sets assetVariant="thumbnail"`).not.toContain(
        'assetVariant="thumbnail"'
      );
    }
  });
});
