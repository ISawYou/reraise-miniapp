import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { WrappedHomeLink } = await import("./wrapped-home-link");
let root: Root;
let element: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
});

afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.unstubAllGlobals();
});

it("shows a Home Wrapped link when the public feature flag is available", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ wrapped_2026_available: true })));
  await act(async () => root.render(<WrappedHomeLink />));
  expect(element.querySelector('a[href="/wrapped/2026"]')?.textContent).toContain("Твои итоги 2026");
  expect(element.querySelector('a[href="/wrapped/2026"]')?.textContent).toContain("Посмотреть итоги года");
});

it("keeps the Wrapped link hidden when the public feature flag is off", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ wrapped_2026_available: false })));
  await act(async () => root.render(<WrappedHomeLink />));
  expect(element.querySelector('a[href="/wrapped/2026"]')).toBeNull();
});
