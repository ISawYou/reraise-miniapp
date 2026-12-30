import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  UnauthorizedActionError: class UnauthorizedActionError extends Error {},
  ForbiddenActionError: class ForbiddenActionError extends Error {},
  actor: vi.fn(),
  preview: vi.fn(),
  import: vi.fn(),
  previewImport: vi.fn(),
  search: vi.fn(),
  map: vi.fn(),
  grant: vi.fn(),
}));

vi.mock("@/lib/admin-auth", () => {
  return {
    assertServerActorRole: h.actor,
    UnauthorizedActionError: h.UnauthorizedActionError,
    ForbiddenActionError: h.ForbiddenActionError,
  };
});
vi.mock("@/features/awards-2026", () => ({
  Awards2026Error: class Awards2026Error extends Error { constructor(message: string, readonly status: number) { super(message); } },
  getAwards2026AdminPreview: h.preview,
  importAwards2026Recipients: h.import,
  previewAwards2026Import: h.previewImport,
  searchAwards2026Players: h.search,
  setManualAwards2026Match: h.map,
  grantPreparedAwards2026: h.grant,
}));

const { GET, POST } = await import("@/app/api/admin/awards/2026/route");

beforeEach(() => {
  h.actor.mockReset();
  h.preview.mockReset();
  h.import.mockReset();
  h.previewImport.mockReset();
  h.search.mockReset();
  h.map.mockReset();
  h.grant.mockReset();
});

describe("/api/admin/awards/2026", () => {
  it("returns the private preview only after the Super Admin role guard succeeds", async () => {
    h.actor.mockResolvedValue({ id: "admin-1", role: "admin" });
    h.preview.mockResolvedValue([{ recipientName: "Private candidate", status: "prepared" }]);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(h.actor).toHaveBeenCalledWith(["admin"]);
    expect(await response.json()).toEqual({ awards: [{ recipientName: "Private candidate", status: "prepared" }] });
  });

  it("does not grant without the explicit confirmation phrase", async () => {
    h.actor.mockResolvedValue({ id: "admin-1", role: "admin" });
    const response = await POST(new Request("https://reraise.test/api/admin/awards/2026", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ recipientKey: "one", confirmation: "yes" }),
    }));
    expect(response.status).toBe(400);
    expect(h.grant).not.toHaveBeenCalled();
  });

  it("previews a private import without writing preparations or granting awards", async () => {
    h.actor.mockResolvedValue({ id: "admin-1", role: "admin" });
    h.previewImport.mockResolvedValue([{ recipientName: "Synthetic Player", resolution: "ambiguous", candidates: [] }]);
    const response = await POST(new Request("https://reraise.test/api/admin/awards/2026", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "preview", items: [{ recipientName: "Synthetic Player" }] }),
    }));
    expect(response.status).toBe(200);
    expect(h.previewImport).toHaveBeenCalledOnce();
    expect(h.import).not.toHaveBeenCalled();
    expect(h.grant).not.toHaveBeenCalled();
  });

  it("rejects staff without Super Admin permission before reading the private roster", async () => {
    h.actor.mockRejectedValue(new h.ForbiddenActionError("forbidden"));
    const response = await GET();
    expect(response.status).toBe(403);
    expect(h.preview).not.toHaveBeenCalled();
  });

  it("allows a Super Admin to import preparations without granting them", async () => {
    h.actor.mockResolvedValue({ id: "admin-1", role: "admin" });
    h.import.mockResolvedValue({ importedCount: 1, alreadyPreparedCount: 0, unresolvedCount: 0 });
    const response = await POST(new Request("https://reraise.test/api/admin/awards/2026", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "import", items: [] }),
    }));
    expect(response.status).toBe(200);
    expect(h.import).toHaveBeenCalledWith([], undefined, "admin-1");
    expect(h.grant).not.toHaveBeenCalled();
  });

  it("passes the authenticated actor and selected grant mode after explicit confirmation", async () => {
    h.actor.mockResolvedValue({ id: "admin-1", role: "admin" });
    h.grant.mockResolvedValue({ granted: [], unresolved: 0, alreadyGranted: 0 });
    const response = await POST(new Request("https://reraise.test/api/admin/awards/2026", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "grant", recipientKey: "one", confirmation: "RERAISE AWARDS 2026" }),
    }));
    expect(response.status).toBe(200);
    expect(h.grant).toHaveBeenCalledWith({ actorId: "admin-1", recipientKey: "one", allResolved: false });
  });
});
