/**
 * @vitest-environment jsdom
 * @vitest-environment-options {"url":"https://re-raise.ru/admin/floor-control/shadow/staff"}
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({ default: () => <div data-testid="mock-next-image" /> }));
const { ShadowPrintAgentPanel } = await import("../floor-print-agent-panel");

const snapshot: Parameters<typeof ShadowPrintAgentPanel>[0]["snapshot"] = {
  session: { id: "production-origin-test-session", status: "active", revision: 1 },
  tables: [], participants: [], events: [],
};

let container: HTMLDivElement;
let root: Root;
let queryPermission: ReturnType<typeof vi.fn>;
let fetchAgent: ReturnType<typeof vi.fn>;

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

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

async function settle() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

describe("production HTTPS to loopback print-agent access", () => {
  afterEach(async () => {
    if (root) await act(async () => root.unmount());
    container?.remove();
    vi.unstubAllGlobals();
  });

  it("waits for an explicit click, then annotates the first request for loopback LNA", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    queryPermission = vi.fn(async () => ({ state: "prompt" }));
    Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: queryPermission } });
    fetchAgent = vi.fn(async () => response({ available: true, paired: false, mode: "spooler", instanceId: "agent-1" }));
    vi.stubGlobal("fetch", fetchAgent);
    installLocalStorage();
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);

    await act(async () => root.render(<ShadowPrintAgentPanel snapshot={snapshot} />));
    await settle();
    expect(window.location.origin).toBe("https://re-raise.ru");
    expect(queryPermission).toHaveBeenCalledWith({ name: "loopback-network" });
    expect(fetchAgent).not.toHaveBeenCalled();

    const connect = container.querySelector("button") as HTMLButtonElement;
    expect(connect.textContent).toBe("Подключить локальный агент");
    await act(async () => { connect.click(); await Promise.resolve(); });
    await settle();

    expect(fetchAgent).toHaveBeenCalled();
    const [url, init] = fetchAgent.mock.calls[0] as unknown as [string, RequestInit & { targetAddressSpace?: string }];
    expect(url).toBe("http://127.0.0.1:3917/health");
    expect(init.targetAddressSpace).toBe("loopback");
    expect(init.mode).toBe("cors");
    expect(container.querySelector("#floor-print-pair-code")).not.toBeNull();
  });

  it("does not contact the agent when permission is denied and gives site-settings guidance", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    queryPermission = vi.fn(async () => ({ state: "denied" }));
    Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: queryPermission } });
    fetchAgent = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", fetchAgent);
    installLocalStorage();
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);

    await act(async () => root.render(<ShadowPrintAgentPanel snapshot={snapshot} />));
    await settle();
    expect(fetchAgent).not.toHaveBeenCalled();
    expect(container.textContent).toContain("настройках сайта");

    const retry = Array.from(container.querySelectorAll("button")).find(button => button.textContent === "Проверить разрешение снова")!;
    await act(async () => { retry.click(); await Promise.resolve(); });
    await settle();
    expect(fetchAgent).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("разрешите re-raise.ru доступ");
    expect(container.textContent).not.toContain("Сохранено подключение");
  });
});
