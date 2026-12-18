import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replayPkoEvents, type PkoEvent } from "@/lib/progressive-knockout-core";
import { PkoLedgerPanel } from "../pko-ledger-panel";
import { getPkoLedgerController, isPkoMutationBlocked, resetPkoLedgerControllersForTests } from "../pko-ledger-controller";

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
async function mount(locked = false, scoringRulesVersion: "current" | "bounty_rebalance_v1" = "current") {
  await act(async () => root.render(<PkoLedgerPanel id="tour" players={players} locked={locked} scoringRulesVersion={scoringRulesVersion} onChanged={vi.fn()} />));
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

  it.each([{ version: "current" as const, nominal: 6 }, { version: "bounty_rebalance_v1" as const, nominal: 10 }])(
    "labels entry creation with the assigned $version bounty",
    async ({ version, nominal }) => {
      await mount(false, version);
      await act(async () => element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      expect(element.querySelector<HTMLButtonElement>('button')?.textContent).not.toContain("+6");
      expect(element.textContent).toContain(`Зафиксировать вход (баунти ${nominal})`);
    },
  );

  it.each([{ version: "current" as const, nominal: 6 }, { version: "bounty_rebalance_v1" as const, nominal: 10 }])(
    "reconciles server-enriched entry payloads for $version and remains ready for KO and re-entry",
    async ({ version, nominal }) => {
      const base = events.map(event => event.kind === "entry" ? { ...event, startingBounty: nominal } : event);
      const added: PkoEvent = { kind: "entry", eventId: "client-entry", entryId: "c1", playerId: "c" };
      const canonicalEntry: PkoEvent = { ...added, startingBounty: nominal };
      const ko: PkoEvent = { kind: "knockout", eventId: "ko-b1", eliminatedEntryId: "b1", shares: [{ recipientEntryId: "a1", points: nominal }] };
      const reentry: PkoEvent = { kind: "entry", eventId: "b-entry-2", entryId: "b2", playerId: "b" };
      h.request.mockReset()
        .mockResolvedValueOnce(snapshot(base))
        .mockResolvedValueOnce(snapshot([...base, canonicalEntry]))
        .mockResolvedValueOnce(snapshot([...base, canonicalEntry, ko]))
        .mockResolvedValueOnce(snapshot([...base, canonicalEntry, ko, { ...reentry, startingBounty: nominal } as PkoEvent]));
      await mount(false, version);
      expect(await act(async () => getPkoLedgerController("tour").append(added))).toBe(true);
      expect(getPkoLedgerController("tour").getSnapshot().mutation).toBe("idle");
      expect(getPkoLedgerController("tour").getSnapshot().ledger?.events.at(-1)).toEqual(canonicalEntry);
      expect(await act(async () => getPkoLedgerController("tour").append(ko))).toBe(true);
      expect(getPkoLedgerController("tour").getSnapshot().mutation).toBe("idle");
      expect(await act(async () => getPkoLedgerController("tour").append(reentry))).toBe(true);
      expect(getPkoLedgerController("tour").getSnapshot().mutation).toBe("idle");
      expect(getPkoLedgerController("tour").getSnapshot().ledger?.snapshot.entries.find(entry => entry.entryId === "b2")?.bounty).toBe(nominal);
    },
  );

  it.each([{ version: "current" as const, nominal: 6 }, { version: "bounty_rebalance_v1" as const, nominal: 10 }])(
    "reconciles a lost committed entry response against canonical $version ledger",
    async ({ version, nominal }) => {
      const base = events.map(event => event.kind === "entry" ? { ...event, startingBounty: nominal } : event);
      const sent: PkoEvent = { kind: "entry", eventId: "lost-entry", entryId: "lost-entry-1", playerId: "c" };
      h.request.mockReset().mockResolvedValueOnce(snapshot(base))
        .mockRejectedValueOnce(new Error("gateway timeout"))
        .mockResolvedValueOnce(snapshot([...base, { ...sent, startingBounty: nominal }]));
      await mount(false, version);
      expect(await act(async () => getPkoLedgerController("tour").append(sent))).toBe(true);
      expect(getPkoLedgerController("tour").getSnapshot().mutation).toBe("idle");
      expect(getPkoLedgerController("tour").getSnapshot().pending).toBeNull();
      expect(getPkoLedgerController("tour").getSnapshot().ledger?.snapshot.entries.find(entry => entry.entryId === "lost-entry-1")?.bounty).toBe(nominal);
    },
  );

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

  it("shows the effective corrected recipient and disables whole-KO undo", async () => {
    const correction: PkoEvent = {
      kind: "correct_knockouts", eventId: "correction-1", reason: "Wrong recipient corrected",
      corrections: [{ targetEventId: "ko-1", shares: [{ recipientEntryId: "c1", points: 6 }] }],
    };
    h.request.mockReset().mockResolvedValue(snapshot([...historyEvents.slice(0, 4), correction]));
    await mount();
    await act(async () => element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
    const row = element.querySelector<HTMLElement>('[data-ko-event-id="ko-1"]')!;
    expect(row.textContent).toContain("Charlie выбил Bravo");
    expect(row.textContent).toContain("Исправлено append-only: Wrong recipient corrected");
    expect(row.querySelector("button")).toBeNull();
  });

  it("previews an append-only recipient correction and requires explicit confirmation", async () => {
    const simple: PkoEvent[] = [
      { kind: "entry", eventId: "entry-a", entryId: "a1", playerId: "a" },
      { kind: "entry", eventId: "entry-b", entryId: "b1", playerId: "b" },
      { kind: "entry", eventId: "entry-c", entryId: "c1", playerId: "c" },
      { kind: "knockout", eventId: "ko-correctable", eliminatedEntryId: "b1", shares: [{ recipientEntryId: "a1", points: 6 }] },
    ];
    const correction: PkoEvent = { kind: "correct_knockouts", eventId: "correction-new", reason: "Wrong recipient", corrections: [{ targetEventId: "ko-correctable", shares: [{ recipientEntryId: "c1", points: 6 }] }] };
    h.request.mockReset().mockResolvedValueOnce(snapshot(simple))
      .mockResolvedValueOnce(snapshot([...simple, correction]))
      .mockResolvedValueOnce(snapshot([...simple, correction]));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      await mount();
      await act(async () => element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      const row = element.querySelector<HTMLElement>('[data-ko-event-id="ko-correctable"]')!;
      const edit = Array.from(row.querySelectorAll("button")).find(button => button.textContent === "Исправить получателя нокаута")!;
      await act(async () => edit.click());
      const select = element.querySelector<HTMLSelectElement>('select[aria-label="Новый получатель KO"]')!;
      await act(async () => { select.value = "c1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
      const reason = element.querySelector<HTMLInputElement>('input[aria-label="Причина исправления KO"]')!;
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Wrong recipient"); reason.dispatchEvent(new Event("input", { bubbles: true })); });
      expect(element.querySelector("[data-ko-correction-preview]")?.textContent).toContain("Исправлено событий: 1");
      const save = Array.from(element.querySelectorAll("button")).find(button => button.textContent === "Подтвердить исправление и записать")!;
      expect(save.disabled).toBe(false);
      await act(async () => save.click());
      expect(confirm.mock.calls[0][0]).toContain("append-only");
      expect(JSON.parse(h.request.mock.calls[1][1].body).event).toMatchObject({ kind: "correct_knockouts", reason: "Wrong recipient", corrections: [{ targetEventId: "ko-correctable", shares: [{ recipientEntryId: "c1", points: 6 }] }] });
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
    const choose = element.querySelector<HTMLSelectElement>('select[aria-label="Выбывший вход PKO"]')!;
    await act(async () => {
      choose.value = "b1";
      choose.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const mode = element.querySelector<HTMLSelectElement>('select[aria-label="Режим нокаута"]')!;
    await act(async () => { mode.value = "shared"; mode.dispatchEvent(new Event("change", { bubbles: true })); });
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
      expect(element.querySelector("[role=alert] button")?.textContent).toContain("Сверил");
    } finally {confirm.mockRestore();}
  });

  it("ignores a delayed older GET after a successful POST and never regresses the revision", async () => {
    let resolveDelayed!: (value: ReturnType<typeof snapshot>) => void;
    let getCount = 0;
    const newEvent: PkoEvent = { kind: "entry", eventId: "entry-c", entryId: "c1", playerId: "c" };
    h.request.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return Promise.resolve(snapshot([...events, newEvent]));
      getCount += 1;
      if (getCount === 2) return new Promise(resolve => { resolveDelayed = resolve; });
      return Promise.resolve(snapshot(events));
    });
    await mount();
    await act(async () => element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
    await act(async () => Array.from(element.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent?.includes("Обновить"))!.click()); // start older GET
    await act(async () => { await getPkoLedgerController("tour").append(newEvent); });
    expect(getPkoLedgerController("tour").getSnapshot().ledger?.revision).toBe(3);
    await act(async () => { resolveDelayed(snapshot(events)); await Promise.resolve(); });
    expect(getPkoLedgerController("tour").getSnapshot().ledger?.revision).toBe(3);
    expect(getPkoLedgerController("tour").getSnapshot().ledger?.events.some(event => event.eventId === "entry-c")).toBe(true);
  });

  it("treats a definitive validation rejection as resolved and does not offer endless retry", async () => {
    h.request.mockReset().mockResolvedValueOnce(snapshot(events))
      .mockRejectedValueOnce(Object.assign(new Error("Некорректная доля KO"), { status: 422 }))
      .mockResolvedValueOnce(snapshot(events))
      .mockResolvedValueOnce(snapshot([...events, { kind: "entry", eventId: "valid", entryId: "valid-entry", playerId: "c" }]));
    await mount();
    const accepted = await act(async () => getPkoLedgerController("tour").append({ kind: "entry", eventId: "bad", entryId: "bad-entry", playerId: "c" }));
    expect(accepted).toBe(false);
    expect(getPkoLedgerController("tour").getSnapshot().mutation).toBe("rejected");
    expect(isPkoMutationBlocked(getPkoLedgerController("tour").getSnapshot())).toBe(false);
    expect(element.querySelector("[role=alert]")?.textContent).toContain("исправьте данные");
    expect(element.querySelector("[role=alert] button")).toBeNull();
    expect(await act(async () => getPkoLedgerController("tour").append({ kind: "entry", eventId: "valid", entryId: "valid-entry", playerId: "c" }))).toBe(true);
  });

  it("keeps a revision conflict locked until a fresh canonical GET succeeds", async () => {
    h.request.mockReset().mockResolvedValueOnce(snapshot(events))
      .mockRejectedValueOnce(Object.assign(new Error("Revision conflict"), { status: 409 }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(snapshot(events));
    await mount();
    await act(async () => { await getPkoLedgerController("tour").append({ kind: "entry", eventId: "retry-later", entryId: "retry-later-entry", playerId: "c" }); });
    let state = getPkoLedgerController("tour").getSnapshot();
    expect(state.mutation).toBe("conflict");
    expect(state.conflictReconciled).toBe(false);
    expect(isPkoMutationBlocked(state)).toBe(true);
    getPkoLedgerController("tour").clearConflict();
    expect(getPkoLedgerController("tour").getSnapshot().mutation).toBe("conflict");
    await act(async () => { await getPkoLedgerController("tour").load(); });
    state = getPkoLedgerController("tour").getSnapshot();
    expect(state.conflictReconciled).toBe(true);
    expect(isPkoMutationBlocked(state)).toBe(true);
    getPkoLedgerController("tour").clearConflict();
    expect(isPkoMutationBlocked(getPkoLedgerController("tour").getSnapshot())).toBe(false);
  });

  it("does not reconcile a reused eventId when its canonical payload differs", async () => {
    const collision = { kind: "entry", eventId: "same-id", entryId: "other-entry", playerId: "c" } satisfies PkoEvent;
    h.request.mockReset().mockResolvedValueOnce(snapshot(events))
      .mockRejectedValueOnce(new Error("gateway timeout"))
      .mockResolvedValueOnce(snapshot([...events, collision]));
    await mount();
    await act(async () => { await getPkoLedgerController("tour").append({ kind: "entry", eventId: "same-id", entryId: "expected-entry", playerId: "c" }); });
    const state = getPkoLedgerController("tour").getSnapshot();
    expect(state.mutation).toBe("conflict");
    expect(state.integrityConflict).toBe(true);
    expect(state.message).toContain("другим содержимым");
    expect(isPkoMutationBlocked(state)).toBe(true);
    getPkoLedgerController("tour").clearConflict();
    expect(getPkoLedgerController("tour").getSnapshot().mutation).toBe("conflict");
  });

  it("rejects a reused entry eventId with a non-canonical starting bounty", async () => {
    const sent: PkoEvent = { kind: "entry", eventId: "bounty-id", entryId: "new-entry", playerId: "c" };
    const collision: PkoEvent = { ...sent, startingBounty: 10 };
    h.request.mockReset().mockResolvedValueOnce(snapshot(events)).mockRejectedValueOnce(new Error("gateway timeout"))
      .mockResolvedValueOnce(snapshot([...events, collision]));
    await mount(false, "current");
    await act(async () => { await getPkoLedgerController("tour").append(sent); });
    expect(getPkoLedgerController("tour").getSnapshot()).toMatchObject({ mutation: "conflict", integrityConflict: true });
  });

  it("resets shared recipient allocations on victim change and keeps shared mode selectable from row quick KO", async () => {
    const sharedReady: PkoEvent[] = [
      { kind: "entry", eventId: "sa", entryId: "a1", playerId: "a" },
      { kind: "entry", eventId: "sb", entryId: "b1", playerId: "b" },
      { kind: "entry", eventId: "sc", entryId: "c1", playerId: "c" },
    ];
    h.request.mockReset().mockResolvedValueOnce(snapshot(sharedReady));
    await mount();
    await act(async () => element.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
    const victim = element.querySelector<HTMLSelectElement>('select[aria-label="Выбывший вход PKO"]')!;
    await act(async () => { victim.value = "a1"; victim.dispatchEvent(new Event("change", { bubbles: true })); });
    const mode = element.querySelector<HTMLSelectElement>('select[aria-label="Режим нокаута"]')!;
    await act(async () => { mode.value = "shared"; mode.dispatchEvent(new Event("change", { bubbles: true })); });
    const choose = element.querySelector<HTMLInputElement>('input[aria-label="Получатель совместного KO Bravo"]')!;
    await act(async () => choose.click());
    await act(async () => { element.querySelector<HTMLInputElement>('input[aria-label="Доля KO Bravo"]')!.value = "6"; element.querySelector<HTMLInputElement>('input[aria-label="Доля KO Bravo"]')!.dispatchEvent(new Event("input", { bubbles: true })); });
    const controller = getPkoLedgerController("tour");
    await act(async () => { controller.beginQuickKo("c1"); });
    expect(element.querySelector<HTMLSelectElement>('select[aria-label="Выбывший вход PKO"]')?.value).toBe("c1");
    expect(element.querySelector<HTMLSelectElement>('select[aria-label="Режим нокаута"]')?.value).toBe("single");
    expect(element.querySelector('input[aria-label="Доля KO Bravo"]')).toBeNull();
    await act(async () => { const nextMode = element.querySelector<HTMLSelectElement>('select[aria-label="Режим нокаута"]')!; nextMode.value = "shared"; nextMode.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(element.querySelector<HTMLSelectElement>('select[aria-label="Режим нокаута"]')?.value).toBe("shared");
  });
});
