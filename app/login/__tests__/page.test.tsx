import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/login/page";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }) }));
vi.mock("@/lib/current-player", () => ({ invalidateCurrentPlayerCache: mocks.invalidate }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mocks.replace.mockReset();
  mocks.refresh.mockReset();
  mocks.invalidate.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) === "/api/auth/me") return Response.json({ error: "No session" }, { status: 401 });
    return Response.json({ ok: true, retryAfterSeconds: 60 });
  }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("web login", () => {
  it("offers email OTP without Telegram login or the email separator", async () => {
    await act(async () => root.render(<LoginPage />));
    expect(container.querySelector('[data-testid="telegram-login"]')).toBeNull();
    expect(container.textContent).not.toContain("Продолжить с Telegram");
    expect(container.textContent).not.toContain("или email");
    expect(container.querySelector('input[type="email"]')).not.toBeNull();

    const email = container.querySelector<HTMLInputElement>('input[type="email"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(email, "  player@example.com ");
      email.dispatchEvent(new Event("input", { bubbles: true }));
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/auth/email/request-code", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ email: "player@example.com", purpose: "login" }),
    }));
    expect(container.textContent).toContain("Письмо отправлено на");
  });
});
