"use client";

import { createContext, useContext, useEffect, useState } from "react";

const WinterEditionContext = createContext(false);

export function WinterEditionProvider({ children, initialEnabled = false }: Readonly<{ children: React.ReactNode; initialEnabled?: boolean }>) {
  const [enabled, setEnabled] = useState(initialEnabled);
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let request: AbortController | undefined;
    const readConfig = async () => {
      request?.abort();
      const currentRequest = new AbortController();
      request = currentRequest;
      let timedOut = false;
      const requestTimeout = window.setTimeout(() => {
        timedOut = true;
        currentRequest.abort();
      }, 10_000);
      try {
        const response = await fetch("/api/runtime/winter-edition", { cache: "no-store", signal: currentRequest.signal });
        if (!response.ok) throw new Error("winter config unavailable");
        const config = await response.json() as { enabled?: boolean };
        if (active && request === currentRequest) setEnabled(config.enabled === true);
      } catch {
        if (active && request === currentRequest && (timedOut || !currentRequest.signal.aborted)) setEnabled(false);
      } finally {
        window.clearTimeout(requestTimeout);
        if (active && request === currentRequest) timer = window.setTimeout(() => void readConfig(), 60_000);
      }
    };
    void readConfig();
    return () => { active = false; request?.abort(); if (timer !== undefined) window.clearTimeout(timer); };
  }, []);
  return <WinterEditionContext.Provider value={enabled}>{children}</WinterEditionContext.Provider>;
}

export function useWinterEdition() {
  return useContext(WinterEditionContext);
}
