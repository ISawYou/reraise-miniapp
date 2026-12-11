"use client";

import { createContext, useContext, useEffect, useState } from "react";

const WinterEditionContext = createContext(false);

export function WinterEditionProvider({ children, initialEnabled = false }: Readonly<{ children: React.ReactNode; initialEnabled?: boolean }>) {
  const [enabled, setEnabled] = useState(initialEnabled);
  useEffect(() => {
    let active = true;
    const readConfig = () => fetch("/api/runtime/winter-edition", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((config: { enabled?: boolean } | null) => { if (active) setEnabled(config?.enabled === true); })
      .catch(() => { if (active) setEnabled(false); });
    void readConfig();
    const timer = window.setInterval(() => void readConfig(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  return <WinterEditionContext.Provider value={enabled}>{children}</WinterEditionContext.Provider>;
}

export function useWinterEdition() {
  return useContext(WinterEditionContext);
}
