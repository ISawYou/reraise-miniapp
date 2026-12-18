import { createHmac } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { pathToFileURL } from "node:url";

const ROLES = Object.freeze({
  frontdesk: Object.freeze({ idKey: "frontDeskId", path: "/admin/floor-control/shadow/staff" }),
  pitboss: Object.freeze({ idKey: "pitBossId", path: "/admin/floor-control/shadow/staff" }),
  dealer: Object.freeze({ idKey: "dealerId", path: "/dealer/shadow-floor" }),
});

export function resolveLocalShadowRoleRequest(method, requestUrl) {
  const url = new URL(requestUrl, "http://floor-control.local");
  const key = url.pathname.replace(/^\/+|\/+$/g, "");
  const role = ROLES[key];
  if (!role) return { kind: "proxy", url };
  if (method !== "GET") return { kind: "method_not_allowed", allow: "GET" };
  // Query parameters (including utm_*) never select a role or session and are
  // intentionally omitted from the role redirect.
  return { kind: "role", key, role };
}

function isPrivateIPv4(host) {
  if (net.isIP(host) !== 4) return false;
  const parts = host.split(".").map(Number);
  return parts[0] === 10 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168);
}

function sameSubnet(address, bindHost) {
  const normalized = String(address || "").replace(/^::ffff:/, "");
  if (bindHost === "127.0.0.1") return normalized === "127.0.0.1";
  if (!isPrivateIPv4(normalized)) return false;
  const actual = normalized.split(".");
  const bind = bindHost.split(".");
  return actual[0] === bind[0] && actual[1] === bind[1] && actual[2] === bind[2];
}

export async function createLocalShadowLanGateway({ bindHost, port, stateFile, appPort = 3032 } = {}) {
  if (process.env.NODE_ENV === "production" || process.env.FLOOR_SHADOW_LOCAL_GATEWAY !== "true") {
    throw new Error("Local synthetic LAN gateway requires explicit local-only opt-in.");
  }
  if (!bindHost || !(bindHost === "127.0.0.1" || isPrivateIPv4(bindHost))) {
    throw new Error("Gateway bind host must be loopback or a private IPv4 address.");
  }
  if (!Number.isInteger(port) || port < 1024 || port > 65535 ||
      !Number.isInteger(appPort) || appPort < 1024 || appPort > 65535 || !stateFile) {
    throw new Error("Invalid local gateway configuration.");
  }
  const stateStat = await stat(stateFile);
  if ((stateStat.mode & 0o077) !== 0) throw new Error("Synthetic sandbox state file permissions must be private.");
  const state = JSON.parse(await readFile(stateFile, "utf8"));
  if (!state.ownerQaSessionId || !state.sessionSecret || !state.frontDeskId || !state.pitBossId || !state.dealerId) {
    throw new Error("Synthetic sandbox state is incomplete.");
  }

  const appHost = "127.0.0.1";
  const expectedHost = bindHost + ":" + port;
  const page = "<!doctype html><meta charset=\"utf-8\"><title>RERAISE Shadow</title><p>Открывается локальная синтетическая песочница…</p>";
  const server = http.createServer((request, response) => {
    if (!sameSubnet(request.socket.remoteAddress, bindHost)) {
      response.writeHead(403); response.end("Private club LAN only"); return;
    }
    if (request.headers.host !== expectedHost) {
      response.writeHead(421); response.end("Expected private LAN host"); return;
    }
    const route = resolveLocalShadowRoleRequest(request.method || "GET", request.url || "/");
    if (route.kind === "method_not_allowed") {
      response.writeHead(405, { Allow: route.allow }); response.end("Method not allowed"); return;
    }
    if (route.kind === "role") {
      const signature = createHmac("sha256", state.sessionSecret).update(state[route.role.idKey]).digest("hex");
      const destination = new URL(route.role.path, "http://" + expectedHost);
      destination.searchParams.set("sessionId", state.ownerQaSessionId);
      destination.searchParams.set("sandboxRole", route.key);
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "set-cookie": "reraise_session=" + state[route.role.idKey] + "." + signature + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800",
      });
      response.end(page + "<script>location.replace(" + JSON.stringify(destination.toString()) + ")</script>");
      return;
    }
    const headers = { ...request.headers, host: appHost + ":" + appPort, "x-forwarded-host": expectedHost, "x-forwarded-proto": "http" };
    if (headers.origin) headers.origin = "http://" + appHost + ":" + appPort;
    if (headers.referer && headers.referer.startsWith("http://" + expectedHost + "/")) {
      headers.referer = headers.referer.replace("http://" + expectedHost, "http://" + appHost + ":" + appPort);
    }
    const upstream = http.request({ hostname: appHost, port: appPort, method: request.method, path: request.url, headers }, upstreamResponse => {
      const responseHeaders = { ...upstreamResponse.headers };
      if (responseHeaders.location) {
        responseHeaders.location = responseHeaders.location.replaceAll("http://" + appHost + ":" + appPort, "http://" + expectedHost);
      }
      response.writeHead(upstreamResponse.statusCode || 502, responseHeaders);
      upstreamResponse.pipe(response);
    });
    upstream.on("error", () => { if (!response.headersSent) response.writeHead(502); response.end("Local sandbox unavailable"); });
    request.pipe(upstream);
  });

  server.on("upgrade", (request, socket, head) => {
    if (!sameSubnet(request.socket.remoteAddress, bindHost) || request.headers.host !== expectedHost) { socket.destroy(); return; }
    const headers = { ...request.headers, host: appHost + ":" + appPort };
    if (headers.origin) headers.origin = "http://" + appHost + ":" + appPort;
    const upstream = http.request({ hostname: appHost, port: appPort, method: request.method, path: request.url, headers });
    upstream.on("upgrade", (response, upstreamSocket, upstreamHead) => {
      socket.write("HTTP/" + response.httpVersion + " " + response.statusCode + " " + response.statusMessage + "\r\n");
      for (const [name, value] of Object.entries(response.headers)) {
        socket.write(name + ": " + (Array.isArray(value) ? value.join(", ") : value) + "\r\n");
      }
      socket.write("\r\n");
      if (upstreamHead.length) socket.write(upstreamHead);
      if (head.length) upstreamSocket.write(head);
      upstreamSocket.pipe(socket).pipe(upstreamSocket);
    });
    upstream.on("error", () => socket.destroy());
    upstream.end();
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, bindHost, resolve);
  });
  return { server, close: () => new Promise(resolve => server.close(resolve)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await createLocalShadowLanGateway({
      bindHost: process.env.FLOOR_SHADOW_GATEWAY_BIND_HOST,
      port: Number(process.env.FLOOR_SHADOW_GATEWAY_PORT || "3042"),
      stateFile: process.env.FLOOR_SHADOW_SANDBOX_STATE_FILE,
      appPort: Number(process.env.FLOOR_SHADOW_APP_PORT || "3032"),
    });
    console.log("Local Shadow LAN gateway ready; private subnet only; automatic printing is not controlled by this process.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Local Shadow LAN gateway failed.");
    process.exitCode = 1;
  }
}
