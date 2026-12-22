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
  await act(async () => root.render(<AdventHomePromo playerId="synthetic-