"use client";

import { useSyncExternalStore } from "react";

const roles = [
  ["admin", "Super Admin"],
  ["frontdesk", "Front Desk"],
  ["pitboss", "Pit Boss"],
  ["dealer", "Dealer"],
] as const;

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}
function getSnapshot() {
  const localHost = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
  return localHost && new URLSearchParams(window.location.search).has("sandboxRole");
}

export function LocalRoleSwitcher({ current }: { current: (typeof roles)[number][0] }) {
  const visible = useSyncExternalStore(subscribe, getSnapshot, () => false);
  if (!visible) return null;
  const requestedPort = Number(new URLSearchParams(window.location.search).get("rolePort"));
  const rolePort = Number.isInteger(requestedPort) && requestedPort >= 1024 && requestedPort <= 65535 ? requestedPort : 3033;
  return <nav aria-label="Локальные тестовые роли" className="flex flex-wrap gap-2 rounded-lg border border-sky-800 bg-sky-950/50 p-2 text-sm">
    <span className="self-center text-xs text-sky-200">Тестовый вход · роли synthetic:</span>
    {roles.map(([role, label]) => <a key={role} aria-current={current === role ? "page" : undefined} href={`http://127.0.0.1:${rolePort}/${role}`} className={`min-h-9 rounded border px-3 py-2 ${current === role ? "border-sky-300 bg-sky-800 font-bold" : "border-sky-800"}`}>{label}</a>)}
  </nav>;
}
