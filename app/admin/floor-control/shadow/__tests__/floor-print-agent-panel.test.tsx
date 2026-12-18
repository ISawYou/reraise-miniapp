import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({ default: () => <div data-testid="mock-next-image" /> }));
const { ShadowPrintAgentPanel } = await import("../floor-print-agent-panel");

const sessionId = "sandbox-session-1234";
const tokenKey = "reraise.floor.print.agent.token.v1";
const snapshot: Parameters<typeof ShadowPrintAgentPanel>[0]["snapshot"] = {
  session: { id: sessionId, status: "active", revision: 1 },
  tables: [], participants: [], events: [],
};
const template = { widthMm: 80, heightMm: 70, mediaMode: "continuous" as const };

let container: HTMLDivElement;
let root: Root;
type TestJob = { id: string; status: string; kind: string; ticket: Record<string, unknown>; template?: typeof template; previewDataUrl?: string; message?: string; parentId?: string; spoolerJobId?: string };
let jobs: TestJob[];
let requests: Array<{ url: string; method: string; body?: Record<string, unknown>; targetAddressSpace?: string }>;
let deferPhysicalResponse: ((response: Response) => void) | null;
let uncertainFailure = false;
let systemPrinterName = "Xprinter_XP_365B";
let staleAgentToken = false;

function installLocalStorage() {
  const values = new Map<string, string>();
  Object.defineProperty(window, "localStorage", { configurable: true, value: {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, String(value)),
  } satisfies Storage });
}

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.history.replaceState(null, "", "/admin/floor-control/shadow/staff");
  installLocalStorage();
  window.localStorage.clear();
  systemPrinterName = "Xprinter_XP_365B";
  staleAgentToken = false;
  window.localStorage.setItem(tokenKey, "local-test-token");
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  jobs = [{ id: "shadow:older-session:event:4:seat", status: "queued", kind: "seat", ticket: { ticketNumber: "OLD-4" } }];
  requests = []; deferPhysicalResponse = null; uncertainFailure = false;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input); const method = String(init.method || "GET");
    const body = typeof init.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : undefined;
    requests.push({ url, method, body, targetAddressSpace: (init as RequestInit & { targetAddressSpace?: string }).targetAddressSpace });
    if (url.endsWith("/health")) return response({ available: true, paired: true, mode: "spooler", instanceId: "agent-instance-1", jobs: jobs.length });
    if (url.endsWith("/api/printers")) return staleAgentToken
      ? response({ error: "Токен устарел" }, 401)
      : response({ mode: "spooler", printers: [{ name: systemPrinterName, status: "ready" }] });
    if (url.endsWith("/api/jobs") && method === "GET") return response({ mode: "spooler", jobs, template });
    if (url.endsWith("/api/jobs") && method === "POST") {
      const current = jobs.find(job => job.id === String(body?.id));
      if (current) return response({ job: current, duplicate: true });
      const job: TestJob = { id: String(body?.id), kind: String(body?.kind), status: "queued", ticket: body?.ticket as Record<string, unknown>, template, previewDataUrl: "data:image/png;base64,dGVzdA==", message: "" };
      jobs = [...jobs, job]; return response({ job, duplicate: false }, 201);
    }
    if (url.includes("/api/jobs/") && url.includes("/print?")) {
      const id = decodeURIComponent(url.split("/api/jobs/")[1].split("/print?")[0]);
      if (uncertainFailure) {
        const source = jobs.find(item => item.id === id)!;
        const job: TestJob = { ...source, status: "uncertain", message: "CUPS: тестовая ошибка" };
        jobs = jobs.map(item => item.id === id ? job : item);
        return response({ error: "CUPS: тестовая ошибка", job }, 502);
      }
      return new Promise<Response>(resolve => { deferPhysicalResponse = () => { const source = jobs.find(item => item.id === id)!; const job: TestJob = { ...source, status: "spooler_submitted", spoolerJobId: "Xprinter_XP_365B-73", message: "CUPS принял Xprinter_XP_365B-73; физический выход не подтверждён" }; jobs = jobs.map(item => item.id === id ? job : item); resolve(response({ job })); }; });
    }
    if (url.includes("/api/jobs/") && url.endsWith("/reprint") && method === "POST") {
      const parentId = decodeURIComponent(url.split("/api/jobs/")[1].split("/reprint")[0]);
      const parent = jobs.find(item => item.id === parentId)!;
      const job: TestJob = { ...parent, id: `${parent.id}:reprint:child-1`, parentId, status: "queued", message: "" };
      jobs = [...jobs, job]; return response({ job }, 201);
    }
    return response({ error: `Unexpected request ${method} ${url}` }, 404);
  }));
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove(); window.localStorage?.clear(); vi.unstubAllGlobals();
});

async function renderAndSettle(target = snapshot) {
  await act(async () => root.render(<ShadowPrintAgentPanel snapshot={target} />));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

describe("Front Desk one-click test printing", () => {
  it("keeps existing local sandbox agent requests on the unchanged local path", async () => {
    await renderAndSettle();
    expect(requests.some(request => request.url.endsWith("/health"))).toBe(true);
    expect(requests.every(request => request.targetAddressSpace === undefined)).toBe(true);
  });

  it("recovers a stale saved queue selection from Windows printer enumeration", async () => {
    systemPrinterName = "XP-365B (Copy 1)";
    window.localStorage.setItem("reraise.floor.print.agent.printer.v1", "Xprinter XP-365B");
    await renderAndSettle();
    const select = container.querySelector('select[aria-label="Принтер"]') as HTMLSelectElement;
    const button = container.querySelector('[data-testid="frontdesk-print-test"]') as HTMLButtonElement;
    expect(select.value).toBe("XP-365B (Copy 1)");
    expect(window.localStorage.getItem("reraise.floor.print.agent.printer.v1")).toBe("XP-365B (Copy 1)");
    expect(button.disabled).toBe(false);
    expect(requests.some(request => request.url.endsWith("/api/printers"))).toBe(true);
  });

  it("clears a rejected browser token and exposes pairing after the agent rotated it", async () => {
    staleAgentToken = true;
    await renderAndSettle();
    expect(window.localStorage.getItem(tokenKey)).toBeNull();
    expect(container.querySelector('input[placeholder="Код с экрана локального агента"]')).not.toBeNull();
    expect(container.textContent).toContain("Введите новый код подключения агента");
  });

  it("turns auto-print off before scanning events after switching sessions", async () => {
    await renderAndSettle();
    const autoPrintToggle = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => { autoPrintToggle.click(); });
    expect(autoPrintToggle.checked).toBe(true);

    const nextSession = { ...snapshot, session: { ...snapshot.session, id: "fresh-synthetic-session" }, events: [] };
    await renderAndSettle(nextSession);
    expect((container.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);

    const admitted = {
      sequence: 1,
      command: "player_admitted",
      payload: { result: { ticketKind: "seat", participantNumber: 1, displayName: "TEST Player 001", ticketNumber: "S-0001", tournamentName: "Fresh synthetic PKO", startingStack: 50000, tableNumber: 1, seatNumber: 1 } },
    };
    await renderAndSettle({ ...nextSession, session: { ...nextSession.session, revision: 2 }, events: [admitted] });
    expect(requests.some(request => request.url.includes("/print?"))).toBe(false);
    expect(jobs.some(job => job.ticket.ticketNumber === "S-0001")).toBe(true);
  });

  it("keeps the verified pairing bootstrap through React StrictMode effect replay", async () => {
    window.history.replaceState(null, "", "/admin/floor-control/shadow/staff?sandboxRole=frontdesk#floorAgent=bootstrap-token");
    window.localStorage.clear();
    await act(async () => root.render(<StrictMode><ShadowPrintAgentPanel snapshot={snapshot} /></StrictMode>));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(window.localStorage.getItem(tokenKey)).toBe("bootstrap-token");
    expect(container.textContent).toContain("Подключение существующего локального агента восстановлено.");
  });

  it("creates and submits exactly one current-session test ticket; never prints queued history", async () => {
    await renderAndSettle();
    const button = container.querySelector('[data-testid="frontdesk-print-test"]') as HTMLButtonElement;
    expect(button?.textContent).toBe("Напечатать тестовый билет");
    expect(button.disabled).toBe(false);
    expect((container.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);

    await act(async () => { button.click(); button.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    const printRequests = requests.filter(request => request.url.includes("/print?"));
    expect(printRequests).toHaveLength(1);
    expect(printRequests[0].url).toContain("printer=Xprinter_XP_365B");
    expect(printRequests[0].url).toContain("expectedInstanceId=agent-instance-1");
    expect(jobs.find(job => String(job.ticket.ticketNumber).startsWith("TEST-"))?.ticket).toMatchObject({ nickname: "TEST PRINT", tableNumber: 1, seatNumber: 1, testLabel: true });
    expect(printRequests[0].url).not.toContain("older-session");

    await act(async () => { deferPhysicalResponse?.(response({ job: { status: "spooler_submitted", message: "Передано в CUPS" } })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("передано в CUPS");
    expect(container.textContent).toContain("Xprinter_XP_365B-73");
    expect(container.textContent).toContain("Физический выход бумаги не подтверждён");
    expect(requests.filter(request => request.url.includes("/print?")).length).toBe(1);
  });

  it("shows CUPS errors and blocks uncertain duplicate submission", async () => {
    uncertainFailure = true;
    await renderAndSettle();
    const button = container.querySelector('[data-testid="frontdesk-print-test"]') as HTMLButtonElement;
    await act(async () => { button.click(); await new Promise(resolve => setTimeout(resolve, 0)); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("CUPS: тестовая ошибка");
    expect(container.textContent).toContain("повтор автоматически не выполняется");
    expect((container.querySelector('[data-testid="frontdesk-print-test"]') as HTMLButtonElement).disabled).toBe(true);
    expect(requests.filter(request => request.url.includes("/print?")).length).toBe(1);
  });

  it("reprint confirmation immediately sends exactly one separate player ticket job", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    jobs = [{ id: `shadow:${sessionId}:event:14:seat`, status: "spooler_submitted", kind: "seat", ticket: { tournamentName: "Тест · PKO", nickname: "TEST Player 014", ticketNumber: "S-0014", startingStack: 50000, kind: "seat", tableNumber: 2, seatNumber: 5 }, template, previewDataUrl: "data:image/png;base64,dGVzdA==", spoolerJobId: "Xprinter_XP_365B-72" }];
    await renderAndSettle();
    const buttons = Array.from(container.querySelectorAll("button"));
    const reprint = buttons.find(button => button.textContent?.includes("Повторить"));
    expect(reprint).toBeTruthy();
    await act(async () => { reprint!.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(requests.filter(request => request.url.endsWith("/reprint"))).toHaveLength(1);
    const printRequests = requests.filter(request => request.url.includes("/print?"));
    expect(printRequests).toHaveLength(1);
    expect(printRequests[0].url).toContain(encodeURIComponent(`${jobs[0].id}:reprint:child-1`));
    await act(async () => { deferPhysicalResponse?.(response({ job: jobs.find(job => job.id === `${jobs[0].id}:reprint:child-1`) })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain("Xprinter_XP_365B-73");
    vi.restoreAllMocks();
  });
});
