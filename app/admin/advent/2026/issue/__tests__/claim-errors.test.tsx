import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/telegram", () => ({ getTelegramInitData: vi.fn(async () => "") }));

const { default: AdventGiftIssuePage } = await import("@/app/admin/advent/2026/issue/page");

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

async function flush() {
  for (let i = 0; i < 10; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

async function click(element: HTMLElement | null) {
  expect(element).not.toBeNull();
  await act(async () => element!.click());
  await flush();
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") return jsonResponse({ error: "Срок действия истёк — турнир завершён." }, 409);
    return jsonResponse({ claims: [
      { id: "00000000-0000-4000-8000-000000000001", playerId: "p1", playerName: "Artem", day: 23, rewardSnapshot: { giftType: "free_reentry", tournamentId: "00000000-0000-4000-8000-000000000010", tournamentTitle: "CLASSIC", tournamentStartAt: "2026-12-23T16:00:00.000Z", title: "Бесплатный re-entry" }, redemptionCode: "RR26-ONE", status: "available", usedAt: null, redemptionAvailability: { available: true, reason: null } },
      { id: "00000000-0000-4000-8000-000000000002", playerId: "p2", playerName: "Mira", day: 24, rewardSnapshot: { giftType: "free_coffee", title: "Кофе", validUntil: "2027-01-23T00:00:00.000Z" }, redemptionCode: "RR26-TWO", status: "available", usedAt: null, redemptionAvailability: null },
    ] });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Advent gift issue errors", () => {
  it("keeps a failed confirmation inside only the matching claim card", async () => {
    await act(async () => root.render(<AdventGiftIssuePage />));
    const input = container.querySelector("input") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(input, "Artem");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    await click(Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.trim() === "Найти") ?? null);

    const first = container.querySelector('[data-testid="advent-claim-00000000-0000-4000-8000-000000000001"]')!;
    const second = container.querySelector('[data-testid="advent-claim-00000000-0000-4000-8000-000000000002"]')!;
    expect(first.textContent).toContain("Действует только на турнире");
    expect(first.textContent).not.toContain("действует до");
    await click(Array.from(first.querySelectorAll("button")).find((button) => button.textContent?.trim() === "Подтвердить фактическую выдачу") ?? null);

    expect(first.querySelector('[role="alert"]')?.textContent).toContain("Срок действия истёк — турнир завершён");
    expect(second.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector(':scope > [role="alert"]')).toBeNull();
  });
});
