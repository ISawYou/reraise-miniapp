import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { DealerShadowView } = await import("../dealer-shadow-view");

const sessionId = "shadow-session";
const tableId = "table-1";
const sessions = [{ id: sessionId, tableNumber: 1, revision: 3, createdAt: "2026-12-17T10:00:00.000Z", tableId }];
const pkoBefore = { sessionId, revision: 3, sessionStatus: "active", sessionPhase: "running", tableNumber: 1, entries: [
  { entryId: "entry-1", playerId: "player-1", bounty: 10, earnedKoPoints: 0, winnerBountyPoints: 0, status: "active" as const },
  { entryId: "entry-2", playerId: "player-2", bounty: 10, earnedKoPoints: 0, winnerBountyPoints: 0, status: "active" as const },
], outstandingBounty: 20, distributedRatingPoints: 0, finished: false };
const tableBefore = { session: { id: sessionId, revision: 3, status: "active" }, table: { id: tableId, tableNumber: 1, state: "open", seats: [
  { number: 1, enabled: true, participant: { id: "player-1", number: 1, name: "TEST Player 001" } },
  { number: 2, enabled: true, participant: { id: "player-2", number: 2, name: "TEST Player 002" } },
] }, participants: [
  { id: "player-1", number: 1, name: "TEST Player 001", arrivedAt: "2026-12-17T10:01:00.000Z", state: "seated", seatNumber: 1 },
  { id: "player-2", number: 2, name: "TEST Player 002", arrivedAt: "2026-12-17T10:02:00.000Z", state: "seated", seatNumber: 2 },
] };

let container: HTMLDivElement;
let root: Root;
let requests: Array<{ url: string; init?: RequestInit }>;
let committed = false;
let postAttempts = 0;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  requests = []; committed = false; postAttempts = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input); requests.push({ url, init });
    if (init?.method === "POST") {
      postAttempts += 1;
      if (postAttempts === 1) { committed = true; throw new TypeError("network response lost after commit"); }
      return new Response(JSON.stringify({ revision: 4, tableNumber: 1 }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.endsWith("/pko")) return new Response(JSON.stringify(committed ? { ...pkoBefore, revision: 4, entries: [{ ...pkoBefore.entries[1], bounty: 15, earnedKoPoints: 5 }] } : pkoBefore), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify(committed ? { ...tableBefore, session: { ...tableBefore.session, revision: 4 } } : tableBefore), { status: 200, headers: { "content-type": "application/json" } });
  }));
});

afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function render() {
  await act(async () => root.render(<DealerShadowView initialSessions={sessions} requestedSessionId={sessionId} />));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

function choose(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  setter?.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Dealer synthetic PKO", () => {
  it("keeps KO unavailable until Pit Boss starts the game", async () => {
    const before = { ...pkoBefore, sessionPhase: "pre_start" as const };
    vi.stubGlobal("fetch", vi.fn(async (input: string) => String(input).endsWith("/pko")
      ? new Response(JSON.stringify(before), { status: 200 })
      : new Response(JSON.stringify(tableBefore), { status: 200 })));
    await render();
    expect(container.textContent).toContain("после того, как Pit Boss подтвердит начало игры");
    expect(container.querySelector('[aria-label="Запись KO дилером"] select')).toBeNull();
  });

  it("retries a lost KO response with the identical event, revision and idempotency key", async () => {
    await render();
    const victim = container.querySelector('select[aria-label="Выбыл"]') as HTMLSelectElement;
    await act(async () => { choose(victim, "entry-1"); });
    const recipient = container.querySelector('select[aria-label="Получатель 1"]') as HTMLSelectElement;
    await act(async () => { choose(recipient, "entry-2"); });
    const submit = Array.from(container.querySelectorAll("button")).find(button => button.textContent === "Подтвердить KO")!;
    await act(async () => submit.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const retry = Array.from(container.querySelectorAll("button")).find(button => button.textContent === "Повторить тот же запрос")!;
    expect(retry).toBeTruthy();
    expect(container.textContent).toContain("Результат KO неизвестен");
    await act(async () => retry.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const posts = requests.filter(request => request.init?.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[1].init?.body).toBe(posts[0].init?.body);
    expect((posts[1].init?.headers as Record<string, string>)["idempotency-key"]).toBe((posts[0].init?.headers as Record<string, string>)["idempotency-key"]);
    expect(JSON.parse(String(posts[0].init?.body))).toMatchObject({ expectedRevision: 3, event: { eliminatedEntryId: "entry-1", shares: [{ recipientEntryId: "entry-2", points: 10 }] } });
    expect(container.textContent).toContain("KO записан в журнал за столом 1");
  });
});
