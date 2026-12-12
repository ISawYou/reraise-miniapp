"use client";

import { createContext, useContext, useEffect, useState } from "react";

export type WinterAppearance = { enabled: boolean; avatarHats: boolean; animatedSnow: boolean; garlands: boolean; holidayBanner: boolean; forcedOff?: boolean };
const OFF: WinterAppearance = { enabled: false, avatarHats: false, animatedSnow: false, garlands: false, holidayBanner: false };
const WinterEditionContext = createContext<WinterAppearance>(OFF);

export function WinterEditionProvider({ children, initialEnabled = false }: Readonly<{ children: React.ReactNode; initialEnabled?: boolean }>) {
  const [appearance, setAppearance] = useState<WinterAppearance>(initialEnabled ? { enabled: true, avatarHats: true, animatedSnow: true, garlands: true, holidayBanner: true } : OFF);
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
        const config = await response.json() as WinterAppearance;
        if (active && request === currentRequest) setAppearance({ enabled: config.enabled === true, avatarHats: config.enabled === true && config.avatarHats === true, animatedSnow: config.enabled === true && config.animatedSnow === true, garlands: config.enabled === true && config.garlands === true, holidayBanner: config.enabled === true && config.holidayBanner === true, forcedOff: config.forcedOff });
      } catch {
        if (active && request === currentRequest && (timedOut || !currentRequest.signal.aborted)) setAppearance(OFF);
      } finally {
        window.clearTimeout(requestTimeout);
        if (active && request === currentRequest) timer = window.setTimeout(() => void readConfig(), 60_000);
      }
    };
    void readConfig();
    return () => { active = false; request?.abort(); if (timer !== undefined) window.clearTimeout(timer); };
  }, []);
  return <WinterEditionContext.Provider value={appearance}>{children}</WinterEditionContext.Provider>;
}

export function useWinterEdition() {
  return useContext(WinterEditionContext).enabled;
}

export function useWinterAppearance() {
  return useContext(WinterEditionContext);
}
