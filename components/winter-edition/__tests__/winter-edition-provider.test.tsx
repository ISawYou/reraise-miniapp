import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WinterEditionProvider, useWinterEdition } from "@/components/winter-edition/winter-edition-provider";

function Probe() { return <output data-testid="enabled">{String(useWinterEdition())}</output>; }

describe("winter config polling", () => {
  let root: ReturnType<typeof createRoot> | undefined;
  let host: HTMLDivElement | undefined;
  afterEach(() => { if (root) act(() => root?.unmount()); host?.remove(); vi.restoreAllMocks(); vi.useRealTimers(); });
  async function mount() {
    host = document.createElement("div"); document.body.append(host); root = createRoot(host);
    await act(async () => { root?.render(<WinterEditionProvider><Probe /></WinterEditionProvider>); await Promise.resolve(); });
  }
  it("fails closed and recovers after rejected, hanging and successful polling requests", async () => {
    vi.useFakeTimers(); let call = 0;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => {
      call += 1;
      if (call === 1) return Promise.resolve({ ok: true, json: async () => ({ enabled: true }) });
      if (call === 2) return Promise.reject(new Error("offline"));
      if (call === 3) return new Promise((_resolve, reject) => {
        const signal = vi.mocked(fetch).mock.calls.at(-1)?.[1]?.signal;
        signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
      return Promise.resolve({ ok: true, json: async () => ({ enabled: true }) });
    }));
    await mount();
    expect(host?.querySelector("output")?.textContent).toBe("true");
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(host?.querySelector("output")?.textContent).toBe("false");
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(host?.querySelector("output")?.textContent).toBe("false");
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(host?.querySelector("output")?.textContent).toBe("true");
  });
});
