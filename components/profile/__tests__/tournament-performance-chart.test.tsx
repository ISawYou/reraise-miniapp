import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PLAYER_ID = "11111111-1111-4111-8111-111111111111";
let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

const { TournamentPerformanceChart } = await import("@/components/profile/tournament-performance-chart");

function result(index: number, points = index, place = index === 0 ? 1 : 12) {
  return {
    tournament_id: `tournament-${index}`,
    tournament_title: `Synthetic tournament ${index}`,
    tournament_start_at: `2026-01-${String((index % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
    place,
    participant_count: 20,
    rating_points: points,
  };
}

async function mount(results: ReturnType<typeof result>[]) {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({
    summary: { tournament_count: results.length, average_place: 7.5, best_place: 1, longest_top10_streak: 3 },
    results: [...results].reverse(),
  }) });
  await act(async () => root.render(<TournamentPerformanceChart playerId={PLAYER_ID} />));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("TournamentPerformanceChart", () => {
  it("keeps zero frozen points as a plotted result and offers an honest no-history state", async () => {
    await mount([result(0, 0, 1)]);
    expect(container.querySelectorAll('g[role="button"]')).toHaveLength(1);
    expect(container.querySelector('g[role="button"]')?.getAttribute("aria-label")).toContain("0 очков");
    expect(container.querySelector('[data-testid="selected-tournament-result"]')?.textContent).toContain("Очки0");

    await act(async () => root.unmount());
    root = createRoot(container);
    await mount([]);
    expect(container.textContent).toContain("Пока нет завершённых турниров");
  });

  it("supports 10, 30 and 100 result windows without a horizontally scrolling chart", async () => {
    await mount(Array.from({ length: 100 }, (_, index) => result(index, index)));
    expect(container.querySelectorAll('g[role="button"]')).toHaveLength(10);
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 400 148");
    expect(container.querySelector("svg")?.getAttribute("class")).toContain("w-full");

    const thirty = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "30");
    await act(async () => thirty?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(container.querySelectorAll('g[role="button"]')).toHaveLength(30);

    const hundred = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "100");
    await act(async () => hundred?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(container.querySelectorAll('g[role="button"]')).toHaveLength(100);
  });
});
