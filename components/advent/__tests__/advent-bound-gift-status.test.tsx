import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/telegram", () => ({ getTelegramInitData: vi.fn(async () => "") }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("next/image", () => ({ default: ({ src, alt }: React.ImgHTMLAttributes<HTMLImageElement> & { src: string }) => <span data-mocked-image={src}>{alt}</span> }));

const { AdventCalendar } = await import("@/components/advent/advent-calendar");

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();

async function flush() {
  for (let i = 0; i < 10; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({
    enabled: true,
    started: true,
    moscowDate: "2026-12-25",
    doors: [{ day: 23, state: "opened", published: true, rewardGranted: true, openedAt: "2026-12-23T09:00:00.000Z", gift: {
      day: 23, title: "Бесплатный re-entry", giftType: "free_reentry", contentType: "free_reentry", tournamentId: "00000000-0000-4000-8000-000000000010",
      tournamentTitle: "CLASSIC 23.12.2026", tournamentStartAt: "2026-12-23T16:00:00.000Z", redemptionCode: "RR26-BOUND", validUntil: "2026-12-24T00:00:00.000Z",
      status: "expired", granted: true, redemptionAvailability: { available: false, reason: "Срок действия истёк — турнир завершён." },
    } }],
    history: [],
  }) });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("Advent tournament gift presentation", () => {
  it("shows a completed bound gift as unavailable without a 30-day label or redemption action", async () => {
    await act(async () => root.render(<AdventCalendar />));
    await flush();
    const door = container.querySelector('button[aria-label="Дверь 23 декабря: Подарок недоступен"]');
    expect(door).not.toBeNull();
    await act(async () => door!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await flush();

    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Действует только на турнире «CLASSIC 23.12.2026»");
    expect(dialog.textContent).toContain("Срок действия истёк — турнир завершён.");
    expect(dialog.textContent?.toLowerCase()).not.toContain("действует до");
    expect(dialog.textContent).not.toContain("Подтвердить фактическую выдачу");
    expect(dialog.textContent).toContain("RR26-BOUND");
  });
});
