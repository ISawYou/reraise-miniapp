import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { WinterAtmosphere, WinterEvergreenCorners, WinterGarland } from "@/components/winter-edition/winter-atmosphere";
import { WinterEditionProvider } from "@/components/winter-edition/winter-edition-provider";

const mounted: Array<{ root: Root; node: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, node } of mounted) {
    act(() => root.unmount());
    node.remove();
  }
  mounted.length = 0;
});

function render(enabled: boolean) {
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  act(() => root.render(<WinterEditionProvider initialEnabled={enabled}><WinterAtmosphere /><WinterGarland /><WinterEvergreenCorners /></WinterEditionProvider>));
  mounted.push({ root, node });
  return node;
}

describe("winter visual atmosphere", () => {
  it("keeps snowfall and the garland decorative and lightweight when enabled", () => {
    const node = render(true);
    const snow = node.querySelector(".winter-snow");
    const garland = node.querySelector(".winter-garland");
    const evergreen = node.querySelector(".winter-evergreen-corners");
    expect(snow?.getAttribute("aria-hidden")).toBe("true");
    expect(snow?.querySelectorAll(".winter-snowflake")).toHaveLength(18);
    expect(snow?.querySelectorAll(".winter-snowflake svg path").length).toBeGreaterThan(18);
    expect(garland?.getAttribute("aria-hidden")).toBe("true");
    expect(garland?.querySelectorAll(".winter-bulb-glass")).toHaveLength(8);
    expect(garland?.querySelector(".winter-garland-wire")).not.toBeNull();
    expect(evergreen?.getAttribute("aria-hidden")).toBe("true");
    expect(evergreen?.querySelectorAll("circle")).toHaveLength(6);
    expect(garland?.querySelectorAll("[id]").length).toBeGreaterThanOrEqual(3);
  });

  it("renders no seasonal overlay when disabled", () => {
    const node = render(false);
    expect(node.querySelector(".winter-snow")).toBeNull();
    expect(node.querySelector(".winter-garland")).toBeNull();
    expect(node.querySelector(".winter-evergreen-corners")).toBeNull();
  });
});
