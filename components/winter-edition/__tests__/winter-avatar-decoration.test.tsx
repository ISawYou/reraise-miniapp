import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { WinterAvatarDecoration } from "@/components/winter-edition/winter-avatar-decoration";
import { WinterEditionProvider } from "@/components/winter-edition/winter-edition-provider";

const roots: Array<{ root: ReturnType<typeof createRoot>; node: HTMLDivElement }> = [];
afterEach(() => { for (const { root, node } of roots) { act(() => root.unmount()); node.remove(); } roots.length = 0; });

function render(enabled: boolean) {
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  act(() => root.render(<WinterEditionProvider initialEnabled={enabled}><WinterAvatarDecoration testId="avatar"><img src="/synthetic-avatar.webp" alt="Игрок" /></WinterAvatarDecoration></WinterEditionProvider>));
  roots.push({ root, node });
  return node;
}

describe("winter avatar decoration", () => {
  it("keeps the original avatar when off", () => {
    const node = render(false);
    expect(node.querySelector("img")?.getAttribute("src")).toBe("/synthetic-avatar.webp");
    expect(node.querySelector(".winter-avatar-hat")).toBeNull();
  });
  it("adds a decorative hat without changing the avatar node", () => {
    const node = render(true);
    expect(node.querySelector("img")?.getAttribute("src")).toBe("/synthetic-avatar.webp");
    const hat = node.querySelector(".winter-avatar-hat");
    expect(hat?.tagName).toBe("svg");
    expect(hat?.querySelector('[id="winter-velvet"]')).not.toBeNull();
    expect(hat?.querySelector('[id="winter-pom"]')).not.toBeNull();
    expect(hat?.querySelectorAll("path").length).toBeGreaterThanOrEqual(7);
    expect(hat?.getAttribute("aria-hidden")).toBe("true");
  });
  it("supports the div fallback child with valid block markup", () => {
    const node = document.createElement("div"); document.body.append(node);
    const root = createRoot(node);
    act(() => root.render(<WinterEditionProvider initialEnabled><WinterAvatarDecoration><div data-testid="avatar-fallback">И</div></WinterAvatarDecoration></WinterEditionProvider>));
    roots.push({ root, node });
    const wrapper = node.querySelector("[data-winter-enabled]");
    expect(wrapper?.tagName).toBe("DIV");
    expect(wrapper?.querySelector("[data-testid='avatar-fallback']")?.textContent).toBe("И");
    expect(wrapper?.querySelector(".winter-avatar-hat")).not.toBeNull();
  });
});
