import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/current-player", () => ({
  resolveCurrentPlayer: () => Promise.resolve({ id: "viewer" }),
}));
vi.mock("@/lib/activity-client", () => ({ logEvent: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));

const { default: LeaderboardPage } = await import("@/app/leaderboard/page");

const row = (id: string, name: string, rating: number) => ({
  player_id: id,
  username: null,
  display_name: name,
  telegram_avatar_url: null,
  custom_avatar_url: null,
  rating,
});

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock = vi.fn(async (url: string) => {
    if (url === "/api/leaderboard/seasons") {
      return {
        ok: true,
        json: async () => ({
          seasons: [
            { id: "winter", title: "WINTER 2026/27", isActive: true, isArchived: false },
            { id: "fall", title: "Fall 2026", isActive: false, isArchived: true },
            { id: "future", title: "Spring 2027", isActive: false, isArchived: false },
          ],
        }),
      } as Response;
    }
    if (url === "/api/leaderboard") {
      return { ok: true, json: async () => ({ season: { id: "winter", title: "WINTER 2026/27" }, leaderboard: [], outOfCompetition: [] }) } as Response;
    }
    if (url === "/api/leaderboard/archive/fall") {
      return {
        ok: true,
        json: async () => ({
          season: { id: "fall", title: "Fall 2026" },
          leaderboard: [row("p1", "Alice", 900), row("p2", "Bob", 800), row("p3", "Carol", 700), row("p4", "Dave", 600), row("viewer", "Viewer", 500)],
          outOfCompetition: [row("ooc", "OOC Player", 999)],
        }),
      } as Response;
    }
    if (url === "/api/players/viewer/following/ids") {
      return { ok: true, json: async () => ({ ids: ["p2"] }) } as Response;
    }
    if (url.startsWith("/api/leaderboard/statistics")) {
      return { ok: true, json: async () => ({ topPlayers: [] }) } as Response;
    }
    return { ok: true, json: async () => ({ leaderboard: [] }) } as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function settle() {
  for (let i = 0; i < 20; i++) {
    await act(async () => await Promise.resolve());
  }
}

async function renderPage() {
  await act(async () => root.render(<LeaderboardPage />));
  await settle();
}

async function selectSeason(id: string) {
  const select = container.querySelector("#rating-season") as HTMLSelectElement;
  select.value = id;
  await act(async () => select.dispatchEvent(new Event("change", { bubbles: true })));
  await settle();
}

describe("season history selector", () => {
  it("selects the active season by default and hides future inactive seasons", async () => {
    await renderPage();
    const select = container.querySelector("#rating-season") as HTMLSelectElement;
    expect(select.value).toBe("winter");
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      "WINTER 2026/27 — текущий",
      "Fall 2026 — завершён",
    ]);
  });

  it("loads the official archive lazily with full rows, OOC and no movement", async () => {
    await renderPage();
    await selectSeason("fall");
    expect(fetchMock).toHaveBeenCalledWith("/api/leaderboard/archive/fall");
    expect(container.textContent).toContain("Итоговый рейтинг");
    expect(container.textContent).toContain("Итоговый ТОП-9 сезона");
    expect(container.textContent).toContain("Alice");
    expect(container.textContent).toContain("Dave");
    expect(container.textContent).toContain("Вне зачёта");
    expect(container.textContent).not.toContain("↑");
  });

  it("scopes following filter to the selected archive", async () => {
    await renderPage();
    await selectSeason("fall");
    const following = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Подписки");
    await act(async () => following?.click());
    await settle();
    expect(fetchMock).toHaveBeenCalledWith("/api/players/viewer/following/ids", { cache: "no-store" });
    expect(container.textContent).toContain("Bob");
    expect(container.textContent).not.toContain("Alice");
  });

  it("does not let a stale archive response overwrite a fast return to the active season", async () => {
    let resolveArchive!: (response: Response) => void;
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/leaderboard/archive/fall") {
        return new Promise<Response>((resolve) => { resolveArchive = resolve; });
      }
      if (url === "/api/leaderboard/seasons") {
        return {
          ok: true,
          json: async () => ({ seasons: [
            { id: "winter", title: "WINTER 2026/27", isActive: true, isArchived: false },
            { id: "fall", title: "Fall 2026", isActive: false, isArchived: true },
          ] }),
        } as Response;
      }
      if (url === "/api/leaderboard") {
        return { ok: true, json: async () => ({ season: { id: "winter", title: "WINTER 2026/27" }, leaderboard: [], outOfCompetition: [] }) } as Response;
      }
      return { ok: true, json: async () => ({ leaderboard: [] }) } as Response;
    });

    await renderPage();
    await selectSeason("fall");
    await selectSeason("winter");
    await act(async () => resolveArchive({
      ok: true,
      json: async () => ({ season: { id: "fall", title: "Fall 2026" }, leaderboard: [row("p1", "Stale", 1)], outOfCompetition: [] }),
    } as Response));
    await settle();
    expect(container.textContent).not.toContain("Stale");
  });
});
