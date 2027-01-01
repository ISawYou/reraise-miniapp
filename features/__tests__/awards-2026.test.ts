import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  repository: {
    resolveExactNames: vi.fn(),
    searchCanonicalPlayers: vi.fn(),
    findCanonicalPlayersByIds: vi.fn(),
    listPreparations: vi.fn(),
    savePreparations: vi.fn(),
    setManualPreparationMatch: vi.fn(),
    listByRecipientKeys: vi.fn(),
    findForCanonicalPlayer: vi.fn(),
    grantMany: vi.fn(),
    acknowledgeForCanonicalPlayer: vi.fn(),
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/repositories", () => ({ playerAwardRepository: h.repository }));

const { Awards2026Error, getPlayerAwards2026, grantPreparedAwards2026, importAwards2026Recipients, previewAwards2026Import, validateAwards2026Import } = await import("@/features/awards-2026");

const roster = [
  { awardYear: 2026, recipientKey: "awards_2026:champion:synthetic-one", recipientName: "Synthetic Player One", awardKey: "awards_2026_champion", title: "ignored by server", nomination: "Synthetic champion", description: "Synthetic citation", location: null },
  { awardYear: 2026, recipientKey: "awards_2026:laureate:synthetic-two", recipientName: "Synthetic Player Two", awardKey: "awards_2026_laureate", title: "ignored by server", nomination: "Synthetic laureate", description: "Synthetic citation", location: null },
  { awardYear: 2026, recipientKey: "awards_2026:ambassador:synthetic-three", recipientName: "Synthetic Player Three", awardKey: "awards_2026_ambassador", title: "ignored by server", nomination: "Synthetic ambassador", description: "Synthetic citation", location: "Synthetic City" },
  { awardYear: 2026, recipientKey: "awards_2026:team:synthetic-four", recipientName: "Synthetic Player Four", awardKey: "awards_2026_team", title: "ignored by server", nomination: "Synthetic team", description: "Synthetic citation", location: null },
];

beforeEach(() => {
  for (const method of Object.values(h.repository)) method.mockReset();
  h.repository.listPreparations.mockResolvedValue([]);
  h.repository.searchCanonicalPlayers.mockResolvedValue([]);
  h.repository.savePreparations.mockResolvedValue({ rows: [], insertedKeys: [] });
  h.repository.listByRecipientKeys.mockResolvedValue([]);
  h.repository.findCanonicalPlayersByIds.mockResolvedValue([]);
  h.repository.findForCanonicalPlayer.mockResolvedValue([]);
});

describe("RERAISE AWARDS 2026 private preparation and issuance", () => {
  it("validates the private import strictly and derives public title and image from the award type", () => {
    const [item] = validateAwards2026Import(roster);
    expect(item.title).toBe("Чемпион года 2026");
    expect(item).not.toHaveProperty("imageUrl");
    expect(() => validateAwards2026Import([...roster, roster[0]])).toThrow(Awards2026Error);
    expect(() => validateAwards2026Import([{ ...roster[0], awardKey: "unknown" }])).toThrow(Awards2026Error);
  });

  it("previews exact, ambiguous, and missing matches without saving or granting", async () => {
    h.repository.resolveExactNames.mockResolvedValue(new Map([
      ["Synthetic Player One", [{ id: "player-1", displayName: "Synthetic Player One" }]],
      ["Synthetic Player Two", [
        { id: "player-2a", displayName: "Synthetic Player Two" },
        { id: "player-2b", displayName: "Synthetic Player Two" },
      ]],
      ["Synthetic Player Three", []],
      ["Synthetic Player Four", []],
    ]));
    const preview = await previewAwards2026Import(roster);
    expect(preview.map((item) => item.resolution)).toEqual(["exact", "ambiguous", "not_found", "not_found"]);
    expect(h.repository.savePreparations).not.toHaveBeenCalled();
    expect(h.repository.grantMany).not.toHaveBeenCalled();
  });

  it("imports idempotently, stores exact matches, and leaves unresolved recipients without grants", async () => {
    h.repository.resolveExactNames.mockResolvedValue(new Map([
      ["Synthetic Player One", [{ id: "player-1", displayName: "Synthetic Player One" }]],
      ["Synthetic Player Two", [
        { id: "player-2a", displayName: "Synthetic Player Two" },
        { id: "player-2b", displayName: "Synthetic Player Two" },
      ]],
      ["Synthetic Player Three", []],
      ["Synthetic Player Four", []],
    ]));
    h.repository.savePreparations.mockImplementation(async (rows: Array<Record<string, unknown>>) => ({
      rows: rows.map((row, index) => ({
        ...row,
        id: `preparation-${index}`,
        preparedAt: new Date(),
        preparedByPlayerId: "admin-id",
        matchedAt: row.matchedPlayerId ? new Date() : null,
        matchedByPlayerId: row.manualMatch ? "admin-id" : null,
      })),
      insertedKeys: [roster[0].recipientKey],
    }));
    const mappings = { [roster[1].recipientKey]: "player-2b" };
    const result = await importAwards2026Recipients(roster, mappings, "admin-id");
    expect(result).toEqual({ importedCount: 1, alreadyPreparedCount: 3, unresolvedCount: 2 });
    const rows = h.repository.savePreparations.mock.calls[0][0];
    expect(rows[0]).toMatchObject({ title: "Чемпион года 2026", matchedPlayerId: "player-1", manualMatch: false });
    expect(rows[1]).toMatchObject({ matchedPlayerId: "player-2b", manualMatch: true });
    expect(rows[2].matchedPlayerId).toBeNull();
    expect(h.repository.grantMany).not.toHaveBeenCalled();
  });

  it("requires a manual selection for ambiguous candidates and rejects an unrelated account", async () => {
    h.repository.resolveExactNames.mockResolvedValue(new Map([[
      "Synthetic Player One", [{ id: "player-a", displayName: "Synthetic Player One" }, { id: "player-b", displayName: "Synthetic Player One" }],
    ]]));
    h.repository.savePreparations.mockImplementation(async (rows: Array<Record<string, unknown>>) => ({
      rows: rows.map((row) => ({ ...row, id: "preparation-1", preparedAt: new Date(), preparedByPlayerId: "admin-id", matchedAt: null, matchedByPlayerId: null })),
      insertedKeys: [],
    }));
    await expect(importAwards2026Recipients([roster[0]], {}, "admin-id")).resolves.toMatchObject({ unresolvedCount: 1 });
    await expect(importAwards2026Recipients([roster[0]], { [roster[0].recipientKey]: "other-player" }, "admin-id"))
      .rejects.toMatchObject({ constructor: Awards2026Error, status: 409 });
  });

  it("grants only prepared recipients, keeps unmatched rows deferred, and remains idempotent", async () => {
    h.repository.listPreparations.mockResolvedValue([
      { ...roster[0], id: "prep-1", matchedPlayerId: "player-1", manualMatch: false, matchedAt: null, matchedByPlayerId: null, preparedAt: new Date(), preparedByPlayerId: "admin-id" },
      { ...roster[1], id: "prep-2", matchedPlayerId: null, manualMatch: false, matchedAt: null, matchedByPlayerId: null, preparedAt: new Date(), preparedByPlayerId: "admin-id" },
    ]);
    h.repository.resolveExactNames.mockResolvedValue(new Map([
      ["Synthetic Player One", [{ id: "player-1", displayName: "Synthetic Player One" }]],
      ["Synthetic Player Two", []],
    ]));
    h.repository.findCanonicalPlayersByIds.mockResolvedValue([{ sourceId: "player-1", id: "player-1", displayName: "Synthetic Player One" }]);
    h.repository.grantMany.mockResolvedValue({ rows: [], insertedRecipientKeys: [roster[0].recipientKey] });
    const result = await grantPreparedAwards2026({ actorId: "admin-id", allResolved: true });
    expect(h.repository.grantMany).toHaveBeenCalledOnce();
    expect(h.repository.grantMany.mock.calls[0][0]).toHaveLength(1);
    expect(result).toMatchObject({ unresolved: 1, alreadyGranted: 0 });
  });

  it("exposes only issued rows to player profiles and resolves art from the public award catalog", async () => {
    h.repository.findForCanonicalPlayer.mockResolvedValue([{
      id: "grant-1", playerId: "player-1", awardKey: "awards_2026_champion", recipientKey: "awards_2026:champion:synthetic-one",
      title: "Чемпион года 2026", nomination: "Synthetic champion", description: "Synthetic citation", location: null,
      grantedAt: new Date("2026-12-30T12:00:00Z"), grantedByPlayerId: "admin-id", grantedByName: "Synthetic Admin", acknowledgedAt: null,
    }]);
    const rows = await getPlayerAwards2026("player-1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "grant-1", imageUrl: "/awards/2026/champion.webp" });
    expect(rows[0]).not.toHaveProperty("recipientKey");
    expect(rows[0]).not.toHaveProperty("grantedByPlayerId");
  });
});
