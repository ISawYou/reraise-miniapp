// Phase 2B.2: /tournaments mounts every open tournament card simultaneously
// (openTournaments.map), and TournamentVisual defaults to loading="eager" --
// so before this change every open tournament's artwork was equally eager,
// same class of cold-load bandwidth competition Phase 2B.1 fixed on Home.
// This mounts the real TournamentsPage with real open-tournament data to
// verify only the first card is eager and every subsequent one is lazy,
// with no change to ordering, mounting, or completed-tournament rendering.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Player, Tournament } from "@/types/domain";

const mocks = vi.hoisted(() => ({
  getVisible: vi.fn(),
  getRegistrations: vi.fn(),
  getCounts: vi.fn(),
  player: null as Player | null,
  authListeners: new Set<() => void>(),
}));

function tournament(overrides: Partial<Tournament> = {}): Tournament {
  return {
    id: "t1",
    title: "Test Tournament",
    start_at: "2099-01-01T00:00:00.000Z",
    max_players: 20,
    kind: "free",
    tournament_type: "classic",
    season_id: null,
    status: "open",
    created_at: "2026-01-01T00:00:00.000Z",
    rating_formula_version: "v2",
    rating_guarantee: null,
    is_final: false,
    ...overrides,
  } as Tournament;
}

const openTournaments = [
  tournament({ id: "open-1", title: "First" }),
  tournament({ id: "open-2", title: "Second" }),
  tournament({ id: "open-3", title: "Third" }),
];

const completedTournaments = [
  tournament({ id: "done-1", title: "Done One", status: "completed" }),
];

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));

vi.mock("@/features/tournaments", () => ({
  getVisibleTournamentsForPlayer: (...args: unknown[]) => mocks.getVisible(...args),
  getPlayerRegistrations: (...args: unknown[]) => mocks.getRegistrations(...args),
  getTournamentRegistrationCounts: (...args: unknown[]) => mocks.getCounts(...args),
  registerPlayerForTournament: vi.fn(),
  cancelPlayerRegistration: vi.fn(),
}));

const player: Player = {
  id: "p1",
  telegram_id: 1,
  username: "p1",
  display_name: "Player One",
  role: "player",
  is_blocked: false,
  can_access_free: true,
  can_access_paid: true,
  accepted_terms_at: "2026-01-01T00:00:00.000Z",
  accepted_terms_version: "v1",
  profile_completed_at: "2026-01-01T00:00:00.000Z",
} as Player;

mocks.player = player;

vi.mock("@/lib/current-player", () => ({
  resolveCurrentPlayer: () => Promise.resolve(mocks.player),
  subscribeToAuthState: (listener: () => void) => {
    mocks.authListeners.add(listener);
    return () => mocks.authListeners.delete(listener);
  },
}));

vi.mock("@/lib/activity-client", () => ({
  logEvent: vi.fn(),
}));

vi.mock("@/lib/tournament-visuals-client", () => ({
  fetchTournamentVisualConfigs: vi.fn().mockResolvedValue({
    classic: {
      tournamentType: "classic",
      assetUrl: "/tournament-assets/classic.png",
      scale: 100,
      offsetX: 0,
      offsetY: 0,
      opacity: 100,
    },
  }),
}));

const { default: TournamentsPage } = await import("@/app/tournaments/page");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.player = player;
  mocks.authListeners.clear();
  mocks.getVisible.mockReset().mockResolvedValue({ open: openTournaments, completed: completedTournaments });
  mocks.getRegistrations.mockReset().mockResolvedValue([]);
  mocks.getCounts.mockReset().mockResolvedValue({});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function openCardImages(): HTMLImageElement[] {
  return Array.from(container.querySelectorAll<HTMLImageElement>("[data-tournament-visual-img]"));
}

async function renderTournamentsList() {
  await act(async () => {
    root.render(<TournamentsPage />);
  });
  for (let i = 0; i < 30 && openCardImages().length === 0; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

describe("/tournaments open-list loading policy (Phase 2B.2)", () => {
  it("refreshes the list without a hosted Realtime client and cleans up its polling interval", () => {
    const source = readFileSync(join(process.cwd(), "app/tournaments/page.tsx"), "utf8");
    expect(source).not.toContain("@/lib/supabase");
    expect(source).toContain("window.setInterval(() => void refresh(true), 10_000)");
    expect(source).toContain('document.visibilityState !== "visible"');
    expect(source).toContain("stopPolling();");
    expect(source).toContain('window.addEventListener("focus", refreshWhenVisible)');
    expect(source).toContain("window.clearInterval(interval)");
  });

  it("mounts all open tournament cards simultaneously, first eager, rest lazy", async () => {
    await renderTournamentsList();

    const imgs = openCardImages();
    expect(imgs.length).toBe(3); // all 3 open cards mounted at once

    expect(imgs[0].getAttribute("loading")).toBe("eager");
    expect(imgs[1].getAttribute("loading")).toBe("lazy");
    expect(imgs[2].getAttribute("loading")).toBe("lazy");
  });

  it("preserves the existing open-tournament ordering", async () => {
    await renderTournamentsList();

    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href^="/tournaments/"]'));
    const openLinks = links.filter((a) => a.getAttribute("href") !== "/tournaments/done-1");
    expect(openLinks.map((a) => a.getAttribute("href"))).toEqual([
      "/tournaments/open-1",
      "/tournaments/open-2",
      "/tournaments/open-3",
    ]);
  });

  it("does not render TournamentVisual for completed tournaments (unchanged)", async () => {
    await renderTournamentsList();

    const completedLink = container.querySelector('a[href="/tournaments/done-1"]');
    expect(completedLink).not.toBeNull();
    expect(completedLink?.querySelector("[data-tournament-visual-img]")).toBeNull();
    expect(container.textContent).toContain("Done One");
  });

  it("stops the polling timer while hidden and resumes with a refresh when visible", async () => {
    const setInterval = vi.spyOn(window, "setInterval");
    const clearInterval = vi.spyOn(window, "clearInterval");
    await renderTournamentsList();
    const initialTimerCount = setInterval.mock.calls.length;
    expect(initialTimerCount).toBeGreaterThan(0);

    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(clearInterval).toHaveBeenCalled();
    const refreshCountWhenHidden = mocks.getVisible.mock.calls.length;

    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(setInterval.mock.calls.length).toBeGreaterThan(initialTimerCount);
    expect(mocks.getVisible.mock.calls.length).toBeGreaterThan(refreshCountWhenHidden);
    setInterval.mockRestore();
    clearInterval.mockRestore();
  });

  it("discards a pending old-account poll after an authentication change", async () => {
    let resolveOldPoll!: (value: { open: Tournament[]; completed: Tournament[] }) => void;
    const oldPoll = new Promise<{ open: Tournament[]; completed: Tournament[] }>((resolve) => {
      resolveOldPoll = resolve;
    });
    const secondPlayer = { ...player, id: "p2", display_name: "Player Two" } as Player;
    await renderTournamentsList();
    mocks.getVisible.mockImplementation((currentPlayer: Player) =>
      currentPlayer.id === "p2"
        ? Promise.resolve({ open: [tournament({ id: "new-account", title: "New account" })], completed: [] })
        : oldPoll
    );
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(mocks.getVisible.mock.calls.length).toBeGreaterThanOrEqual(2);

    mocks.player = secondPlayer;
    await act(async () => {
      for (const listener of mocks.authListeners) listener();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("New account");

    await act(async () => {
      resolveOldPoll({ open: [tournament({ id: "stale-account", title: "Stale account" })], completed: [] });
      await Promise.resolve();
    });
    expect(container.textContent).toContain("New account");
    expect(container.textContent).not.toContain("Stale account");
  });

  it("keeps waitlist promotion behavior when a refreshed registration becomes registered", async () => {
    mocks.getRegistrations
      .mockResolvedValueOnce([{ tournament_id: "open-1", status: "waitlist" }])
      .mockResolvedValueOnce([{ tournament_id: "open-1", status: "registered" }]);
    await renderTournamentsList();

    await act(async () => window.dispatchEvent(new Event("focus")));

    expect(container.textContent).toContain("Вы переместились из списка ожидания в основной список: First");
  });
});
