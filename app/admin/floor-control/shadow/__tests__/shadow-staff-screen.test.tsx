import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../synthetic-pko-panel", () => ({ SyntheticPkoPanel: () => <div data-testid="pko-panel" /> }));
vi.mock("../floor-print-agent-panel", () => ({ ShadowPrintAgentPanel: ({ onAutoPrintStatus }: { onAutoPrintStatus?: (state: { enabled: boolean; ready: boolean }) => void }) => <button data-testid="print-panel" onClick={() => onAutoPrintStatus?.({ enabled: true, ready: true })}>Напечатать тестовый билет</button> }));
const { ShadowStaffScreen } = await import("../shadow-staff-screen");

let container: HTMLDivElement;
let root: Root;
const tableId = "table-1";
const sessionId = "session-1";
const snapshot = {
  capabilities: ["front_desk"],
  session: { id: sessionId, status: "active", phase: "pre_start", revision: 1 },
  tables: [{ id: tableId, tableNumber: 1, state: "open", seats: [{ number: 1, enabled: true, participant: null }] }],
  participants: [
    { id: "p1", number: 1, name: "TEST Player 001", arrivedAt: null, state: "unseated", tableId: null, seatNumber: null, queueNumber: null },
    { id: "p2", number: 2, name: "TEST Player 002", arrivedAt: null, state: "unseated", tableId: null, seatNumber: null, queueNumber: null },
  ],
  queue: [], events: [],
};
let commandRequests: Array<{ url: string; body: Record<string, unknown> }>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  commandRequests = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = String(input);
    if (init.method === "POST") { commandRequests.push({ url, body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ revision: 2 }), { status: 200, headers: { "content-type": "application/json" } }); }
    return new Response(JSON.stringify(url.includes("/staff/sessions/") ? snapshot : { sessions: [{ id: sessionId, createdAt: "2026-12-16T10:00:00Z", revision: 1, status: "active", capabilities: ["front_desk"] }] }), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function render() {
  await act(async () => root.render(<ShadowStaffScreen initialSessions={[{ id: sessionId, createdAt: "2026-12-16T10:00:00Z", revision: 1, status: "active", capabilities: ["front_desk"] }]} />));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

describe("Front Desk owner workflow", () => {
  it("puts searchable player intake above the room map and exposes one-step admission and manual ticket printing", async () => {
    await render();
    expect(container.querySelector('[data-testid="admit-player-1"]')?.textContent).toBe("Принять и посадить");
    expect(container.querySelector('[data-testid="print-panel"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="print-panel"]')?.closest("details")).toBeNull();
    const intake = container.querySelector('[aria-label="Участники и приход"]')!;
    const map = Array.from(container.querySelectorAll("h2")).find(node => node.textContent?.startsWith("Карта зала"))!;
    expect(intake.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const search = container.querySelector('input[placeholder="Начните вводить ник"]') as HTMLInputElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "002"); search.dispatchEvent(new Event("input", { bubbles: true })); search.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.querySelector('[data-testid="staff-participant-1"]')).toBeNull();
    expect(container.querySelector('[data-testid="staff-participant-2"]')).not.toBeNull();
  });

  it("changes the admission label only when the agent reports ready auto-print", async () => {
    await render();
    const admit = container.querySelector('[data-testid="admit-player-1"]')!;
    expect(admit.textContent).toBe("Принять и посадить");
    await act(async () => container.querySelector('[data-testid="print-panel"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(admit.textContent).toBe("Принять, посадить и распечатать");
  });

  it("Pit Boss can select an occupied seat then atomically request a confirmed swap", async () => {
    const nativeConfirm = vi.spyOn(window, "confirm");
    const pitSnapshot = {
      ...snapshot,
      capabilities: ["pit_boss"],
      participants: snapshot.participants.map((player, index) => ({ ...player, arrivedAt: "2026-12-17T10:00:00Z", state: "seated", tableId, seatNumber: index + 1 })),
      tables: [{ id: tableId, tableNumber: 1, state: "open", seats: [
        { number: 1, enabled: true, participant: { id: "p1", name: "TEST Player 001" } },
        { number: 2, enabled: true, participant: { id: "p2", name: "TEST Player 002" } },
      ] }],
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
      if (init.method === "POST") { commandRequests.push({ url: String(input), body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ revision: 2 }), { status: 200, headers: { "content-type": "application/json" } }); }
      return new Response(JSON.stringify(String(input).includes("/staff/sessions/") ? pitSnapshot : { sessions: [{ id: sessionId, createdAt: "2026-12-16T10:00:00Z", revision: 1, status: "active", capabilities: ["pit_boss"] }] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    await act(async () => root.render(<ShadowStaffScreen initialSessions={[{ id: sessionId, createdAt: "2026-12-16T10:00:00Z", revision: 1, status: "active", capabilities: ["pit_boss"] }]} />));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const first = container.querySelector('[aria-label="Стол 1, место 1: TEST Player 001"]')!;
    const second = container.querySelector('[aria-label="Стол 1, место 2: TEST Player 002"]')!;
    await act(async () => first.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => second.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(commandRequests).toHaveLength(0);
    const confirmPlan = Array.from(container.querySelectorAll("button")).find(button => button.textContent?.startsWith("Подтвердить весь план"))!;
    expect(confirmPlan.textContent).toContain("2 перемещений");
    await act(async () => confirmPlan.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(commandRequests).toHaveLength(1);
    expect(commandRequests[0].body).toMatchObject({ command: "batch_move_plan", expectedRevision: 1, moves: [{ participantId: "p1", tableId, seatNumber: 2 }, { participantId: "p2", tableId, seatNumber: 1 }] });
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("supports desktop drag-and-drop to a free seat without a duplicate click command", async () => {
    const nativeConfirm = vi.spyOn(window, "confirm");
    const pitSnapshot = {
      ...snapshot,
      capabilities: ["pit_boss"],
      participants: snapshot.participants.map((player, index) => ({ ...player, arrivedAt: "2026-12-17T10:00:00Z", state: index ? "unseated" : "seated", tableId: index ? null : tableId, seatNumber: index ? null : 1 })),
      tables: [{ id: tableId, tableNumber: 1, state: "open", seats: [
        { number: 1, enabled: true, participant: { id: "p1", name: "TEST Player 001" } },
        { number: 2, enabled: true, participant: null },
      ] }],
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
      if (init.method === "POST") { commandRequests.push({ url: String(input), body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ revision: 2 }), { status: 200, headers: { "content-type": "application/json" } }); }
      return new Response(JSON.stringify(String(input).includes("/staff/sessions/") ? pitSnapshot : { sessions: [{ id: sessionId, createdAt: "2026-12-16T10:00:00Z", revision: 1, status: "active", capabilities: ["pit_boss"] }] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    await act(async () => root.render(<ShadowStaffScreen initialSessions={[{ id: sessionId, createdAt: "2026-12-16T10:00:00Z", revision: 1, status: "active", capabilities: ["pit_boss"] }]} />));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const source = container.querySelector('[aria-label="Стол 1, место 1: TEST Player 001"]')!;
    const target = container.querySelector('[aria-label="Стол 1, место 2: свободно"]')!;
    const transfer = { effectAllowed: "", value: "", setData(_type: string, value: string) { this.value = value; }, getData() { return this.value; } };
    const dragStart = new Event("dragstart", { bubbles: true, cancelable: true });
    Object.defineProperty(dragStart, "dataTransfer", { value: transfer });
    await act(async () => source.dispatchEvent(dragStart));
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: transfer });
    await act(async () => target.dispatchEvent(drop));
    await act(async () => target.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(commandRequests).toHaveLength(0);
    const confirmPlan = Array.from(container.querySelectorAll("button")).find(button => button.textContent?.startsWith("Подтвердить весь план"))!;
    await act(async () => confirmPlan.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(commandRequests).toHaveLength(1);
    expect(commandRequests[0].body).toMatchObject({ command: "batch_move_plan", moves: [{ participantId: "p1", tableId, seatNumber: 2 }], expectedRevision: 1 });
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("supports touch move to a free seat and suppresses the follow-up synthetic click", async () => {
    const nativeConfirm = vi.spyOn(window, "confirm");
    const pitSnapshot = {
      ...snapshot,
      capabilities: ["pit_boss"],
      participants: snapshot.participants.map((player, index) => ({ ...player, arrivedAt: "2026-12-17T10:00:00Z", state: index ? "unseated" : "seated", tableId: index ? null : tableId, seatNumber: index ? null : 1 })),
      tables: [{ id: tableId, tableNumber: 1, state: "open", seats: [
        { number: 1, enabled: true, participant: { id: "p1", name: "TEST Player 001" } },
        { number: 2, enabled: true, participant: null },
      ] }],
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
      if (init.method === "POST") { commandRequests.push({ url: String(input), body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ revision: 2 }), { status: 200, headers: { "content-type": "application/json" } }); }
      return new Response(JSON.stringify(String(input).includes("/staff/sessions/") ? pitSnapshot : { sessions: [{ id: sessionId, createdAt: "2026-12-16T10:00:00Z", revision: 1, status: "active", capabilities: ["pit_boss"] }] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    await act(async () => root.render(<ShadowStaffScreen initialSessions={[{ id: sessionId, createdAt: "2026-12-16T10:00:00Z", revision: 1, status: "active", capabilities: ["pit_boss"] }]} />));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const source = container.querySelector('[aria-label="Стол 1, место 1: TEST Player 001"]')!;
    const target = container.querySelector('[aria-label="Стол 1, место 2: свободно"]')!;
    const originalElementFromPoint = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => target });
    await act(async () => source.dispatchEvent(new Event("touchstart", { bubbles: true })));
    const touchEnd = new Event("touchend", { bubbles: true, cancelable: true });
    Object.defineProperty(touchEnd, "changedTouches", { value: [{ clientX: 2, clientY: 2 }] });
    await act(async () => document.dispatchEvent(touchEnd));
    await act(async () => target.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(commandRequests).toHaveLength(0);
    const confirmPlan = Array.from(container.querySelectorAll("button")).find(button => button.textContent?.startsWith("Подтвердить весь план"))!;
    await act(async () => confirmPlan.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    if (originalElementFromPoint) Object.defineProperty(document, "elementFromPoint", originalElementFromPoint);
    else Reflect.deleteProperty(document, "elementFromPoint");
    expect(commandRequests).toHaveLength(1);
    expect(commandRequests[0].body).toMatchObject({ command: "batch_move_plan", moves: [{ participantId: "p1", tableId, seatNumber: 2 }], expectedRevision: 1 });
    expect(nativeConfirm).not.toHaveBeenCalled();
  });
});
