import { describe, expect, it } from "vitest";

import { EDIT_TOURNAMENT_TYPE_OPTIONS } from "@/config/tournament-type-options";

describe("Edit tournament type selector", () => {
  it('includes Crazy Pineapple mapped to tournament_type "crazy_pineapple"', async () => {
    expect(EDIT_TOURNAMENT_TYPE_OPTIONS).toContainEqual({
      value: "crazy_pineapple",
      label: "Crazy Pineapple",
    });
  });
});
