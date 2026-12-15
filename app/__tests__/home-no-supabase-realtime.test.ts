// Home does not depend on a hosted Realtime client for tournament updates.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(process.cwd(), "app/page.tsx"), "utf8");

describe("Home (app/page.tsx) -- no Supabase Realtime dependency", () => {
  it("does not import the Supabase client", () => {
    expect(source).not.toContain("@/lib/supabase");
    expect(source).not.toMatch(/\bsupabase\b/);
  });

  it("does not open a Realtime channel subscription", () => {
    expect(source).not.toContain(".channel(");
    expect(source).not.toContain("postgres_changes");
    expect(source).not.toContain("removeChannel");
  });

  it("still contains the required Home boot/render pieces this phase must preserve", () => {
    expect(source).toContain("TournamentCard");
    expect(source).toContain("<Podium");
    expect(source).toContain("bootTimedOut");
    expect(source).toContain("BootRecoveryScreen");
    expect(source).toContain("useTournamentLiveState");
    expect(source).toContain("refreshHomeData");
  });
});
