import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TrophyMedal } from "@/components/trophies/trophy-medal";

describe("TrophyMedal rendering", () => {
  it("keeps compact transparent artwork contained at its native layout size without decorative glow", () => {
    const markup = renderToStaticMarkup(
      <TrophyMedal image="/trophies/formats/bounty.png" name="Bounty" earned size="compact" />,
    );

    expect(markup).toContain("w-[34px]");
    expect(markup).toContain('sizes="34px"');
    expect(markup).toContain("object-contain");
    expect(markup).not.toContain("overflow-hidden");
    expect(markup).not.toContain("drop-shadow");
    expect(markup).toContain("%2Ftrophies%2Fformats%2Fbounty.png");
  });
});
