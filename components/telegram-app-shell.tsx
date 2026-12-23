"use client";

import { useEffect } from "react";
import type { TelegramWebApp, TelegramWebAppInset } from "@/lib/telegram";
import {
  getTelegramWebApp,
  isTelegramMiniAppContext,
  loadTelegramWebAppScript,
} from "@/lib/telegram";

export function TelegramAppShell() {
  // Empty deps: TelegramAppShell lives in layout.tsx and never unmounts during
  // SPA navigation. Running on every pathname change was wrong — it repeatedly
  // called requestFullscreen(), which temporarily zeroed contentSafeAreaInset.top
  // before safeAreaChanged could restore it, leaving --app-top-offset at half
  // the correct value on every page transition.
  //
  // The safeAreaChanged / contentSafeAreaChanged listeners (set up once below)
  // handle all real changes. CSS variables on document.documentElement.style
  // persist across routes.
  useEffect(() => {
    let cancelled = false;
    let cleanupInsetsListener: (() => void) | undefined;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const applyInsetVariables = (
      prefix: "safe-area-inset" | "content-safe-area-inset",
      inset?: TelegramWebAppInset
    ) => {
      if (typeof document === "undefined") return;
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty(`--tg-${prefix}-top`, `${inset?.top ?? 0}px`);
      rootStyle.setProperty(`--tg-${prefix}-bottom`, `${inset?.bottom ?? 0}px`);
      rootStyle.setProperty(`--tg-${prefix}-left`, `${inset?.left ?? 0}px`);
      rootStyle.setProperty(`--tg-${prefix}-right`, `${inset?.right ?? 0}px`);
    };

    // In fullscreen Telegram Mini App two layers sit above the WebView:
    //   safeAreaInset.top        = system status bar  (e.g. 47px iPhone)
    //   contentSafeAreaInset.top = Telegram close bar (e.g. 44-48px)
    //
    // The correct top offset is their SUM.
    //
    // RACE CONDITION: Telegram fires safeAreaChanged and contentSafeAreaChanged
    // as two separate events. Reading both fields immediately in the first event
    // gives a wrong partial sum (e.g. 47+0=47 before contentSafeAreaChanged fires).
    // The debounce below collapses both events into a single recompute after
    // 30 ms so we always see the settled values from both events.
    const computeAndApplyOffset = (webApp: TelegramWebApp) => {
      if (typeof document === "undefined") return;

      // This function is only reachable after initWebApp() confirmed a valid
      // Telegram context. Do not re-check URL launch params here: after SPA
      // navigation they are absent even though Telegram's inset fields remain
      // authoritative, and clearing the offset would shift every app route.

      const safeTop = webApp.safeAreaInset?.top ?? 0;
      const contentTop = webApp.contentSafeAreaInset?.top ?? 0;
      const total = safeTop + contentTop;
      const hasSafeAreaApi = Boolean(webApp.safeAreaInset || webApp.contentSafeAreaInset);
      // Wrapped keeps the system and Telegram chrome values separate so its
      // CSS can choose a single effective inset. Publish zeros as well: leaving
      // an old non-zero value after fullscreen/orientation changes clips UI.
      applyInsetVariables("safe-area-inset", webApp.safeAreaInset);
      applyInsetVariables("content-safe-area-inset", webApp.contentSafeAreaInset);

      const wa = webApp as TelegramWebApp & { platform?: string; version?: string };

      console.log("[telegram-shell]", {
        pathname: typeof window !== "undefined" ? window.location.pathname : "",
        platform: wa.platform,
        version: wa.version,
        safeAreaInset: webApp.safeAreaInset,
        contentSafeAreaInset: webApp.contentSafeAreaInset,
        safeTop,
        contentTop,
        total,
        viewportHeight: wa.viewportHeight,
        viewportStableHeight: wa.viewportStableHeight,
        isFullscreen: wa.isFullscreen,
        usingFallback: total === 0,
        cssVar: document.documentElement.style.getPropertyValue("--app-top-offset"),
      });

      if (total > 0 || hasSafeAreaApi) {
        document.documentElement.style.setProperty("--app-top-offset", `${total}px`);
        return;
      }

      // Fallback: real values not available yet (before first safeAreaChanged
      // fires after requestFullscreen, or on older Telegram without the API).
      // For iOS in fullscreen: status bar (~47px) + close bar (~44px) ≈ 90px.
      // For Android: ~56px. safeAreaChanged will correct this once it fires.
      const platform =
        wa.platform ??
        (/iPhone|iPad|iPod/i.test(window.navigator.userAgent) ? "ios" : "");
      document.documentElement.style.setProperty(
        "--app-top-offset",
        platform === "ios" ? "90px" : "56px"
      );
    };

    const scheduledSync = (webApp: TelegramWebApp) => {
      if (cancelled) return;
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      // 30 ms gives both safeAreaChanged and contentSafeAreaChanged time to
      // arrive before we read the final values from the webApp object.
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (!cancelled) computeAndApplyOffset(webApp);
      }, 30);
    };

    const initWebApp = async () => {
      let webApp = getTelegramWebApp();

      if (!webApp && isTelegramMiniAppContext()) {
        webApp = await loadTelegramWebAppScript(2500);
      }

      if (!webApp || cancelled) return;

      // Each Telegram WebApp method is version-gated on the client (e.g.
      // requestFullscreen throws a synchronous WebAppMethodUnsupported on
      // older clients/platforms). These calls used to share one try block,
      // so a throw from an earlier call (typically requestFullscreen)
      // silently skipped every call after it — including
      // disableVerticalSwipes(), which is what stops Telegram's own
      // swipe-to-close gesture recognizer from eating vertical drags that
      // should scroll the page. Isolate each call so one unsupported method
      // can never block the rest.
      const safeInvoke = (fn: (() => void) | undefined, label: string) => {
        if (typeof fn !== "function") return;
        try {
          fn();
        } catch (error) {
          console.error(`Telegram WebApp.${label} failed:`, error);
        }
      };

      safeInvoke(webApp.ready?.bind(webApp), "ready");
      safeInvoke(webApp.expand?.bind(webApp), "expand");
      safeInvoke(webApp.requestFullscreen?.bind(webApp), "requestFullscreen");
      safeInvoke(webApp.disableVerticalSwipes?.bind(webApp), "disableVerticalSwipes");
      safeInvoke(() => webApp.setBackgroundColor?.("#000000"), "setBackgroundColor");
      safeInvoke(() => webApp.setHeaderColor?.("#000000"), "setHeaderColor");

      try {
        // Initial read — values may be 0 before safeAreaChanged fires.
        computeAndApplyOffset(webApp);

        // Telegram reports system, content, viewport, and fullscreen changes
        // independently. Debounce them into one read after values settle.
        const onSafeAreaChanged = () => scheduledSync(webApp!);
        const onContentSafeAreaChanged = () => scheduledSync(webApp!);
        const onFullscreenChanged = () => scheduledSync(webApp!);
        const onViewportChanged = () => scheduledSync(webApp!);
        const telegramEvents = [
          ["safeAreaChanged", onSafeAreaChanged],
          ["contentSafeAreaChanged", onContentSafeAreaChanged],
          ["fullscreenChanged", onFullscreenChanged],
          ["fullscreenFailed", onFullscreenChanged],
          ["viewportChanged", onViewportChanged],
        ] as const;

        if (typeof webApp.onEvent === "function") {
          for (const [event, handler] of telegramEvents) webApp.onEvent(event, handler);
        }

        const onWindowViewportChange = () => scheduledSync(webApp!);
        window.addEventListener("resize", onWindowViewportChange);
        window.addEventListener("orientationchange", onWindowViewportChange);
        window.visualViewport?.addEventListener("resize", onWindowViewportChange);

        cleanupInsetsListener = () => {
          if (debounceTimer !== null) {
            clearTimeout(debounceTimer);
            debounceTimer = null;
          }
          if (typeof webApp!.offEvent === "function") {
            for (const [event, handler] of telegramEvents) webApp!.offEvent(event, handler);
          }
          window.removeEventListener("resize", onWindowViewportChange);
          window.removeEventListener("orientationchange", onWindowViewportChange);
          window.visualViewport?.removeEventListener("resize", onWindowViewportChange);
        };
      } catch (error) {
        console.error("Telegram app shell init error:", error);
      }
    };

    // Immediate best-effort offset before async initWebApp runs.
    const earlyWebApp = getTelegramWebApp();
    if (earlyWebApp && isTelegramMiniAppContext()) {
      computeAndApplyOffset(earlyWebApp);
    }

    void initWebApp();

    return () => {
      cancelled = true;
      cleanupInsetsListener?.();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
