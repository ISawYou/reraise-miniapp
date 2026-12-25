import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & Record<string, unknown>) => <a href={href} {...rest}>{children}</a>,
}));

const { ExpandedPlayerResults } = await import("@/components/leaderboard/expanded-player-results");
const PLAYER_ID = "11111111-1111-4111-8111-111111111111";
const SEASON_ID = "22222222-2222-4222-8222-222222222222";
let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    summary: { tournament_count: 7, wins: 2, best_place: 1 },
    results: [{ tournament_id: "t1", tournament_title: "Synthetic final", tournament_start_at: "2026-12-24T10:00:00.000Z", place: 1, participant_count: 20, rating_points: 0 }],
  }) });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("ExpandedPlayerResults", () => {
  it("loads seven completed results for the selected season and links to the public profile", async () => {
    await act(async () => root.render(<ExpandedPlayerResults playerId={PLAYER_ID} seasonId={SEASON_ID} />));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/players/${PLAYER_ID}/performance?limit=7&seasonId=${SEASON_ID}`);
    expect(container.textContent).toContain("Последние турниры сезона");
    expect(container.textContent).toContain("Synthetic final");
    expect(container.textContent).toContain("Очки: 0");
    expect(container.querySelector("a")?.getAttribute("href")).toBe(`/players/${PLAYER_ID}`);
  });
});
