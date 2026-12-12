import { describe, expect, it } from "vitest";

describe("Edit tournament type selector", () => {
  it('includes Crazy Pineapple mapped to tournament_type "crazy_pineapple"', async () => {
    const { TOURNAMENT_TYPE_OPTIONS } = await import(
      "@/app/admin/tournaments/[id]/edit/page"
    );

    expect(TOURNAMENT_TYPE_OPTIONS).toContainEqual({
      value: "crazy_pineapple",
      label: "Crazy Pineapple",
    });
  });
});
