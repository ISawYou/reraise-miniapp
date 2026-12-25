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
    expect(container.querySelectorAll('g[role="option"]')).toHaveLength(1);
    expect(container.querySelector('g[role="option"]')?.getAttribute("aria-label")).toContain("0 очков");
    expect(container.querySelector('[data-testid="selected-tournament-result"]')?.textContent).toContain("Очки0");

    await act(async () => root.unmount());
    root = createRoot(container);
    await mount([]);
    expect(container.textContent).toContain("Пока нет завершённых турниров");
  });

  it("keeps 10 results compact and gives 30/100 results a scrollable touch target", async () => {
    await mount(Array.from({ length: 100 }, (_, index) => result(index, index)));
    expect(container.querySelectorAll('g[role="option"]')).toHaveLength(10);
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 400 148");
    expect(container.querySelector("svg")?.getAttribute("style")).toContain("width: 100%");

    const thirty = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "30");
    await act(async () => thirty?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(container.querySelectorAll('g[role="option"]')).toHaveLength(30);
    const thirtySvg = container.querySelector("svg")!;
    expect(thirtySvg.getAttribute("style")).toContain("564px");
    expect(container.querySelector('[data-testid="performance-chart-scroll"]')?.className).toContain("overflow-x-auto");
    const thirtyPlotWidth = Number(thirtySvg.getAttribute("viewBox")?.split(" ")[2]);
    const thirtyTargetIndex = 18;
    const thirtyResultIndex = 100 - 30 + thirtyTargetIndex;
    const thirtyTargetX = 12 + ((thirtyPlotWidth - 24) * thirtyTargetIndex) / 29;
    vi.spyOn(thirtySvg, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 564, bottom: 142, width: 564, height: 142,
      toJSON: () => ({}),
    } as DOMRect);
    await act(async () => thirtySvg.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: thirtyTargetX })));
    expect(container.querySelector(`#performance-result-tournament-${thirtyResultIndex}`)?.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector('[data-testid="selected-tournament-result"]')?.textContent).toContain(`Synthetic tournament ${thirtyResultIndex}`);

    const hundred = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "100");
    await act(async () => hundred?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(container.querySelectorAll('g[role="option"]')).toHaveLength(100);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("style")).toContain("1824px");

    // Simulate a touch at an arbitrary point on the internally scrollable plot.
    const targetIndex = 73;
    const plotWidth = Number(svg.getAttribute("viewBox")?.split(" ")[2]);
    const x = 12 + ((plotWidth - 24) * targetIndex) / 99;
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 1824, bottom: 142, width: 1824, height: 142,
      toJSON: () => ({}),
    } as DOMRect);
    await act(async () => svg.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x })));
    expect(container.querySelector(`#performance-result-tournament-${targetIndex}`)?.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector('[data-testid="selected-tournament-result"]')?.textContent).toContain(`Synthetic tournament ${targetIndex}`);

    await act(async () => svg.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight" })));
    expect(container.querySelector(`#performance-result-tournament-${targetIndex + 1}`)?.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector('[data-testid="selected-tournament-result"]')?.textContent).toContain(`Synthetic tournament ${targetIndex + 1}`);
  });
});
