import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replayPkoEvents, type PkoEvent } from "@/lib/progressive-knockout-core";
import { PkoLedgerPanel } from "../pko-ledger-panel";
import { resetPkoLedgerControllersForTests } from "../pko-ledger-controller";

const h = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/lib/client-request", () => ({ fetchAdminJson: h.request }));

let element: HTMLDivElement;
let root: Root;
const players = [
  { id: "a", name: "Alpha", status: "registered", arrived: true, eliminated: false, rebuys: 1 },
  { id: "b", name: "Bravo", status: "registered", arrived: true, eliminated: false, rebuys: 1 },
  { id: "c", name: "Charlie", status: "waitlist", arrived: false, eliminated: false, rebuys: 0 },
];
const snapshot = (events: PkoEvent[]) => ({
  revision: events.length, events, snapshot: replayPkoEvents(events),
});
const events: PkoEvent[] = [
  { kind: "entry", eventId: "first", entryId: "a1", playerId: "a" },
  { kind: "entry", eventId: "second", entryId: "b1", playerId: "b" },
];
const historyEvents: PkoEvent[] = [
  { kind: "entry", eventId: "entry-a1", entryId: "a1", playerId: "a" },
  { kind: "entry", eventId: "entry-b1", entryId: "b1", playerId: "b" },
  { kind: "entry", eventId: "entry-c1", entryId: "c1", playerId: "c" },
  { kind: "knockout", eventId: "ko-1", eliminatedEntryId: "b1", shares: [{ recipientEntryId: "a1", points: 6 }] },
  { kind: "entry", eventId: "entry-b2", entryId: "b2", playerId: "b" },
  { kind: "knockout", eventId: "ko-2", eliminatedEntryId: "a1", shares: [{ recipientEntryId: "b2", points: 3 }, { recipientEntryId: "c1", points: 6 }] },
  { kind: "knockout", eventId: "ko-3", eliminatedEntryId: "c1", shares: [{ recipientEntryId: "b2", points: 9 }] },
];

beforeEach(() => {
  resetPkoLedgerControllersForTests();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
  h.request.mockReset().mockResolvedValue(snapshot(events));
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
});
async function mount(locked = false) {
  await act(async () => root.render(<PkoLedgerPanel id="tour" players={players} locked={locked} onChanged={vi.fn()} />));
}

describe("PKO console ledger UI", () => {
  it("starts collapsed and preserves the ledger when toggled", async () => {
    await act(async () => root.render(<PkoLedgerPanel id="tour" players={players} locked={false} onChanged={vi.fn()} />));
    const toggle = element.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    const content = element.querySelector<HTMLElement>('[id="pko-ledger-content-tour"]')!;
    expect(toggle.textContent).toContain("Показать журнал PKO");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(content.hidden).toBe(true);
    await act(async () => toggle.click());
    expect(toggle.textContent).toContain("Свернуть журнал PKO");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(content.hidden).toBe(false);
    await act(async () => toggle.click());
    expect(content.hidden).toBe(true);
  });

  it("reads the live ledger and shows per-entry bounties and active recipients", async () => {
    await mount();
    expect(h.request).toHaveBeenCalledWith("/api/admin/tournaments/tour/pko-ledger", undefined, { retries: 0 });
    expect(element.textContent).toContain("PROGRESSIVE KNOCKOUT");
    expect(element.textContent).toContain("Alpha");
    expect(element.textContent).toContain("Bravo");
    expect(element.textContent).toContain("6");
    const recipient = element.querySelector<HTMLSelectElement>('select[aria-label="Игрок PKO для нового входа"]')!;
    expect(Array.from(recipient.options).map(option => option.value)).toEqual([""]);
  });

  it("renders KO history from entry IDs, including joint shares and later re-entry recipients", async () => {
    h.request.mockReset().mockResolvedValue(snapshot(historyEvents));
    await mount();
    await act(async () => element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
    const history = element.querySelector<HTMLElement>("[data-ko-history]")!;
    expect(history.textContent).toContain("KO #1");
    expect(history.textContent).toContain("Alpha выбил Bravo");
    expect(history.textContent).toContain("Выбыл Alpha");
    expect(history.textContent).toContain("Bravo — 3 очков");
    expect(history.textContent).toContain("Charlie — 6 очков");
    expect(history.textContent).toContain("Bravo выбил Charlie");
    expect(history.textContent).not.toContain("ko-1");
  });

  it("confirms a human-readable undo and sends the exact knockout event ID", async () => {
    const voided = [...historyEvents.slice(0, 4), { kind: "void_knockout", eventId: "void-1", targetEventId: "ko-1" } satisfies PkoEvent];
    h.request.mockReset().mockResolvedValueOnce(snapshot(historyEvents.slice(0, 4))).mockResolvedValueOnce(snapshot(voided));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      await mount();
      await act(async () => element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      const row = element.querySelector<HTMLElement>('[data-ko-event-id="ko-1"]')!;
      await act(async () => row.querySelector<HTMLButtonElement>("button")!.click());
      expect(confirm.mock.calls[0][0]).toContain("Alpha выбил Bravo");
      expect(JSON.parse(h.request.mock.calls[1][1].body).event).toMatchObject({ kind: "void_knockout", targetEventId: "ko-1" });
      expect(row.textContent).toContain("Отменён");
      expect(row.querySelector("button")).toBeNull();
    } finally {
      confirm.mockRestore();
    }
  });

  it("keeps history visible and explains a dependent undo rejection", async () => {
    h.request.mockReset().mockResolvedValueOnce(snapshot(historyEvents.slice(0, 4)))
      .mockRejectedValueOnce(new Error("Зависимое событие"))
      .mockResolvedValueOnce(snapshot(historyEvents.slice(0, 4)));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      await mount();
      await act(async () => element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      await act(async () => element.querySelector<HTMLElement>('[data-ko-event-id="ko-1"] button')!.click());
      expect(element.querySelector<HTMLElement>("[data-ko-history]")?.textContent).toContain("Alpha выбил Bravo");
      expect(element.textContent).toContain("Другие KO не изменены");
      expect(element.textContent).toContain("Зависимое событие");
    } finally {
      confirm.mockRestore();
    }
  });

  it("never exposes mutating controls in a locked console", async () => {
    await mount(true);
    expect(element.querySelector('select[aria-label="Выбывший вход PKO"]')).toBeNull();
    expect(Array.from(element.querySelectorAll("button")).find(button => button.textContent === "Обновить")).not.toBeUndefined();
    expect(h.request).toHaveBeenCalledTimes(1);
  });

  it("requires exact explicit KO shares, not a guessed recipient", async () => {
    await mount();
    const mode = element.querySelector<HTMLSelectElement>('select[aria-label="Режим нокаута"]')!;
    await act(async () => { mode.value = "shared"; mode.dispatchEvent(new Event("change", { bubbles: true })); });
    const choose = element.querySelector<HTMLSelectElement>('select[aria-label="Выбывший вход PKO"]')!;
    await act(async () => {
      choose.value = "b1";
      choose.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => element.querySelector<HTMLInputElement>('input[aria-label="Получатель совместного KO Alpha"]')!.click());
    expect(element.querySelector<HTMLInputElement>('input[aria-label="Доля KO Alpha"]')).not.toBeNull();
    expect(element.textContent).toContain("Распределено: 0 / 6");
    const submit = Array.from(element.querySelectorAll("button")).find(button => button.textContent === "Записать KO")!;
    expect(submit.disabled).toBe(true);
    expect(h.request).toHaveBeenCalledTimes(1);
  });

  it("locks conflicting actions and preserves the exact retry after reload", async () => {
    h.request.mockReset().mockResolvedValueOnce(snapshot(events))
      .mockRejectedValueOnce(new Error("network timeout"))
      .mockResolvedValueOnce(snapshot(events))
      .mockResolvedValueOnce(snapshot(events));
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
    try {
      await mount();
      await act(async()=>element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      const victim=element.querySelector<HTMLSelectElement>('select[aria-label="Выбывший вход PKO"]')!;
      await act(async()=>{victim.value="b1";victim.dispatchEvent(new Event("change",{bubbles:true}));});
      const recipient=element.querySelector<HTMLSelectElement>('select[aria-label="Получатель KO"]')!;
      await act(async()=>{recipient.value="a1";recipient.dispatchEvent(new Event("change",{bubbles:true}));});
      await act(async()=>Array.from(element.querySelectorAll("button")).find(b=>b.textContent==="Записать KO")!.click());
      const original=JSON.parse(h.request.mock.calls[1][1].body);
      expect(element.querySelector<HTMLButtonElement>("[role=alert] button")?.textContent).toContain("Повторить");
      expect(element.querySelector<HTMLSelectElement>('select[aria-label="Выбывший вход PKO"]')?.disabled).toBe(true);
      await act(async()=>Array.from(element.querySelectorAll("button")).find(b=>b.textContent==="Обновить")!.click()); // reload must preserve retry state
      expect(element.querySelector("[role=alert]")?.textContent).toContain("Повторить то же событие");
      h.request.mockResolvedValueOnce(snapshot([...events,{kind:"knockout",eventId:(original.event as PkoEvent).eventId,eliminatedEntryId:"b1",shares:[{recipientEntryId:"a1",points:6}]}]));
      await act(async()=>element.querySelector<HTMLButtonElement>("[role=alert] button")!.click());
      const retried=JSON.parse(h.request.mock.calls[4][1].body);
      expect(retried).toEqual(original);
      expect(h.request.mock.calls[4][1].body).toBe(h.request.mock.calls[1][1].body);
    } finally {confirm.mockRestore();}
  });

  it("reconciles a finish whose POST response was lost from canonical events", async () => {
    const before:PkoEvent[]=[
      {kind:"entry",eventId:"ea",entryId:"a1",playerId:"a"},
      {kind:"entry",eventId:"eb",entryId:"b1",playerId:"b"},
      {kind:"knockout",eventId:"kb",eliminatedEntryId:"b1",shares:[{recipientEntryId:"a1",points:6}]},
    ];
    h.request.mockReset().mockResolvedValueOnce(snapshot(before)).mockRejectedValueOnce(new Error("gateway timeout")).mockImplementationOnce(async()=>{
      const event=JSON.parse(h.request.mock.calls[1][1].body).event as PkoEvent;
      return snapshot([...before,event]);
    });
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
    try {
      await mount();
      await act(async()=>element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      await act(async()=>Array.from(element.querySelectorAll("button")).find(b=>b.textContent==="Начислить и закрыть журнал")!.click());
      expect(h.request.mock.calls[1][1].body).toContain('"kind":"finish"');
      expect(element.textContent).toMatch(/Журнал закрыт/);
      expect(element.querySelector("[role=alert] button")).toBeNull();
    } finally {confirm.mockRestore();}
  });

  it("uses structured 409 status instead of matching error text", async () => {
    h.request.mockReset().mockResolvedValueOnce(snapshot(events))
      .mockRejectedValueOnce(Object.assign(new Error("Conflict"),{status:409}))
      .mockResolvedValueOnce(snapshot(events));
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
    try {
      await mount();
      await act(async()=>element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      const victim=element.querySelector<HTMLSelectElement>('select[aria-label="Выбывший вход PKO"]')!;
      await act(async()=>{victim.value="b1";victim.dispatchEvent(new Event("change",{bubbles:true}));});
      const recipient=element.querySelector<HTMLSelectElement>('select[aria-label="Получатель KO"]')!;
      await act(async()=>{recipient.value="a1";recipient.dispatchEvent(new Event("change",{bubbles:true}));});
      await act(async()=>Array.from(element.querySelectorAll("button")).find(b=>b.textContent==="Записать KO")!.click());
      expect(element.textContent).toContain("подтвердите новое действие");
      expect(element.querySelector("[role=alert]")?.textContent).not.toContain("Повторить то же событие");
    } finally {confirm.mockRestore();}
  });
});
