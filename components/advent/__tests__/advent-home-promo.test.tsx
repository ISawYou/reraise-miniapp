import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/telegram", () => ({ getTelegramInitData: vi.fn(async () => "") }));
const { AdventHomePromo } = await import("../advent-calendar");
let root: Root;
let element: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
  const values = new Map<string, string>();
  Object.defineProperty(window, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    clear: () => values.clear(),
  } });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    enabled: true,
    started: true,
    ended: false,
    moscowDate: "2026-12-22",
    doors: [{ day: 22, state: "available" }],
  })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.unstubAllGlobals();
});

it("shows the daily first-entry prompt and keeps the home calendar card after dismissal", async () => {
  await act(async () => root.render(<AdventHomePromo playerId="synthetic-player" />));
  expect(element.querySelector('[role="dialog"]')?.textContent).toContain("Дверь 22 ждёт тебя");
  expect(element.querySelector('a[href="/advent/2026"]')?.textContent).toContain("Новогодний адвент РЕРЕЙЗ");
  expect(element.querySelector('a[href="/advent/2026"]')?.textContent).toContain("Открой подарок дня");
  expect(element.querySelector('a[href="/wrapped/2026"]')).toBeNull();
  await act(async () => Array.from(element.querySelectorAll("button")).find((button) => button.textContent === "Позже сегодня")!.click());
  expect(element.querySelector('[role="dialog"]')).toBeNull();
  expect(window.localStorage.getItem("reraise.advent.prompt.synthetic-player.2026-12-22")).toBe("dismissed");

  await act(async () => root.unmount());
  root = createRoot(element);
  await act(async () => root.render(<AdventHomePromo playerId="synthetic-player" />));
  expect(element.querySelector('[role="dialog"]')).toBeNull();
  expect(element.querySelector('a[href="/advent/2026"]')).not.toBeNull();
});

it("does not leak a dismissed prompt to another account", async () => {
  window.localStorage.setItem("reraise.advent.prompt.synthetic-player.2026-12-22", "dismissed");
  await act(async () => root.render(<AdventHomePromo playerId="another-player" />));
  expect(element.querySelector('[role="dialog"]')).not.toBeNull();
});

it("keeps the home Advent card but changes its action after today's door is already opened", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    enabled: true,
    started: true,
    ended: false,
    moscowDate: "2026-12-23",
    doors: [{ day: 23, state: "opened" }, { day: 22, state: "available" }],
  })));
  await act(async () => root.render(<AdventHomePromo playerId="synthetic-player" />));
  const card = element.querySelector('a[href="/advent/2026"]');
  expect(card?.textContent).toContain("Смотреть календарь");
  expect(card?.textContent).not.toContain("Открой подарок дня");
});
