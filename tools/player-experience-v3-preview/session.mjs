import { createHmac } from "node:crypto";

export const BASE_URL = process.env.PREVIEW_BASE_URL || "http://127.0.0.1:3036";
export const SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET) throw new Error("Set the local SESSION_SECRET used by the preview app");
export const SCENARIOS = {
  newbie: { id: "00000000-0000-4000-8000-000000000801", label: "Новичок", target: null },
  empty: { id: "00000000-0000-4000-8000-000000000802", label: "Без наград", target: null },
  veteran: { id: "00000000-0000-4000-8000-000000000803", label: "Опытный игрок", target: null },
  collector: { id: "00000000-0000-4000-8000-000000000804", label: "Большая коллекция", target: null },
  visitor: { id: "00000000-0000-4000-8000-000000000805", label: "Чужой профиль", target: "00000000-0000-4000-8000-000000000804" },
};
export function signedSession(id) {
  const mac = createHmac("sha256", SESSION_SECRET).update(id).digest("hex");
  return `${id}.${mac}`;
}
export function routeFor(scenario, route) {
  const account = SCENARIOS[scenario];
  if (!account) throw new Error(`Unknown scenario: ${scenario}`);
  return route === "profile" ? `/players/${account.target || account.id}` : "/";
}
