export const FLOOR_PRINT_AGENT_ORIGIN = "http://127.0.0.1:3917";
export const FLOOR_PRINT_PRODUCTION_ORIGIN = "https://re-raise.ru";

export type AgentPageOriginPolicy = "local" | "production" | "unsupported";
export type LoopbackPermissionState = "granted" | "denied" | "prompt";

function isPrivateIPv4(host: string) {
  const octets = host.split(".").map(Number);
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  return octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168);
}

export function getAgentPageOriginPolicy(origin: string): AgentPageOriginPolicy {
  if (origin === FLOOR_PRINT_PRODUCTION_ORIGIN) return "production";
  try {
    const url = new URL(origin);
    const localHost = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if ((url.protocol === "http:" || url.protocol === "https:") && localHost) return "local";
    if (url.protocol === "http:" && isPrivateIPv4(url.hostname)) return "local";
  } catch {
    // Invalid and opaque origins are not trusted to access the local agent.
  }
  return "unsupported";
}

export async function queryLoopbackPermission(): Promise<LoopbackPermissionState> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) return "prompt";
  try {
    // Chromium exposes the granular permission. Do not query its legacy alias.
    const descriptor = { name: "loopback-network" } as unknown as PermissionDescriptor;
    const status = await navigator.permissions.query(descriptor);
    if (status.state === "granted") return "granted";
    if (status.state === "denied") return "denied";
    return "prompt";
  } catch {
    // Older browsers may not recognize this permission; an explicit fetch gesture is the fallback.
    return "prompt";
  }
}

export function fetchFloorPrintAgent(url: string, init: RequestInit = {}) {
  const productionHttpsPage = typeof window !== "undefined" && window.location.origin === FLOOR_PRINT_PRODUCTION_ORIGIN;
  const request = {
    ...init,
    mode: "cors",
    ...(productionHttpsPage ? { targetAddressSpace: "loopback" as const } : {}),
  } as RequestInit & { targetAddressSpace?: "loopback" };
  return fetch(url, request);
}
