"use client";

import { createContext, useContext } from "react";

const WinterEditionContext = createContext(false);

export function WinterEditionProvider({ enabled, children }: Readonly<{ enabled: boolean; children: React.ReactNode }>) {
  return <WinterEditionContext.Provider value={enabled}>{children}</WinterEditionContext.Provider>;
}

export function useWinterEdition() {
  return useContext(WinterEditionContext);
}
