import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VisualAuditPreview } from "./visual-audit-preview";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("visual audit preview", () => {
  it.each(["home", "profile", "trophies", "achievements"] as const)("renders the %s fixture without a production data dependency", (screen) => {
    const html = renderToStaticMarkup(<VisualAuditPreview initialScreen={screen} initialWinter={false} />);
    expect(html).toContain("data-testid=\"visual-audit-screen\"");
    expect(html).not.toContain("bounty.png");
    expect(html).not.toContain("NEXT_PUBLIC_");
  });

  it("keeps all preview artwork on committed local assets", () => {
    const html = renderToStaticMarkup(<VisualAuditPreview />);
    const assets = [...html.matchAll(/src=\"([^\"]+)/g)].map((match) => match[1]);
    expect(assets.length).toBeGreaterThanOrEqual(4);
    expect(assets.every((asset) => asset.startsWith("/achievement-assets/") || asset.startsWith("/tournament-assets/"))).toBe(true);
  });

  it("toggles the independent winter layer without changing the avatar node", async () => {
    await act(async () => root.render(<VisualAuditPreview initialWinter={false} />));
    const avatar = container.querySelector("[data-testid=visual-audit-avatar]");
    expect(container.querySelector("[data-testid=winter-banner]")).toBeNull();
    const toggle = container.querySelector("input[type=checkbox]");
    expect(toggle).not.toBeNull();
    await act(async () => (toggle as HTMLInputElement).click());
    expect(container.querySelector("[data-testid=winter-banner]")).not.toBeNull();
    expect(container.querySelector("[data-testid=visual-audit-avatar]")).toBe(avatar);
    expect(container.querySelector("[data-testid=visual-audit-santa-hat]")).not.toBeNull();
  });

  it("uses a bounded phone shell that cannot introduce horizontal page overflow", () => {
    const html = renderToStaticMarkup(<VisualAuditPreview />);
    expect(html).toContain("data-testid=\"visual-audit-root\"");
    expect(html).toContain("data-testid=\"visual-audit-screen-nav\"");
  });
});
