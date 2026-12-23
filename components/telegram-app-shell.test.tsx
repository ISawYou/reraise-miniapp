import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TelegramAppShell } from "./telegram-app-shell";
import type { TelegramWebApp } from "@/lib/telegram";

describe("TelegramAppShell safe areas", () => {
  let root: Root;
  let host: HTMLDivElement;
  let webApp: TelegramWebApp;
  let listeners: Map<string, Set<() => void>>;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    listeners = new Map();
    webApp = {
      initData: "synthetic-mini-app",
      platform: "ios",
      version: "8.0",
      isFullscreen: true,
      safeAreaInset: { top: 47, bottom: 34, left: 0, right: 0 },
      contentSafeAreaInset: { top: 44, bottom: 0, left: 0, right: 0 },
      ready: () => undefined,
      expand: () => undefined,
      requestFullscreen: () => undefined,
      disableVerticalSwipes: () => undefined,
      onEvent: (event, handler) => {
        const handlers = listeners.get(event) ?? new Set();
        handlers.add(handler);
        listeners.set(event, handlers);
      },
      offEvent: (event, handler) => listeners.get(event)?.delete(handler),
    };
    window.Telegram = { WebApp: webApp };
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    delete window.Telegram;
    for (const name of ["--app-top-offset", "--tg-safe-area-inset-top", "--tg-safe-area-inset-bottom", "--tg-content-safe-area-inset-top", "--tg-content-safe-area-inset-bottom"]) {
      document.documentElement.style.removeProperty(name);
    }
  });

  it("publishes both inset layers and recomputes them after fullscreen/viewport changes", async () => {
    await act(async () => root.render(<TelegramAppShell />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)));

    expect(document.documentElement.style.getPropertyValue("--app-top-offset")).toBe("91px");
    expect(document.documentElement.style.getPropertyValue("--tg-safe-area-inset-top")).toBe("47px");
    expect(document.documentElement.style.getPropertyValue("--tg-content-safe-area-inset-top")).toBe("44px");
    expect(document.documentElement.style.getPropertyValue("--tg-safe-area-inset-bottom")).toBe("34px");

    webApp.safeAreaInset = { top: 24, bottom: 16, left: 0, right: 0 };
    webApp.contentSafeAreaInset = { top: 48, bottom: 28, left: 0, right: 0 };
    webApp.isFullscreen = false;
    await act(async () => {
      listeners.get("fullscreenChanged")?.forEach((handler) => handler());
      listeners.get("viewportChanged")?.forEach((handler) => handler());
      await new Promise((resolve) => setTimeout(resolve, 40));
    });

    expect(document.documentElement.style.getPropertyValue("--app-top-offset")).toBe("72px");
    expect(document.documentElement.style.getPropertyValue("--tg-safe-area-inset-bottom")).toBe("16px");
    expect(document.documentElement.style.getPropertyValue("--tg-content-safe-area-inset-bottom")).toBe("28px");
  });

  it("keeps the existing platform fallback for Telegram clients without inset APIs", async () => {
    webApp.platform = "android";
    webApp.version = "7.10";
    webApp.safeAreaInset = undefined;
    webApp.contentSafeAreaInset = undefined;

    await act(async () => root.render(<TelegramAppShell />));

    expect(document.documentElement.style.getPropertyValue("--app-top-offset")).toBe("56px");
  });
});
