import { describe, expect, it } from "vitest";
import { selectPlayerScopedValue } from "@/lib/player-scoped-state";

describe("player-scoped UI state", () => {
  it("hides the previous player's trophy summary while the next account is loading", () => {
    const previous = {
      playerId: "player-old",
      value: { trophies: ["old-account-medal"] },
    };

    expect(selectPlayerScopedValue(previous, "player-new")).toBeNull();
    expect(selectPlayerScopedValue(previous, null)).toBeNull();
    expect(selectPlayerScopedValue(previous, "player-old")).toEqual(previous.value);
  });
});
