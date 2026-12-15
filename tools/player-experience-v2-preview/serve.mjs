import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const preview = resolve(root, "tools/player-experience-v2-preview");
const publicRoot = resolve(root, "public");
const mime = { ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml" };

function safePath(base, relative) {
  const file = resolve(base, `.${relative}`);
  if (file !== base && !file.startsWith(`${base}${sep}`)) return null;
  return file;
}

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  const isAsset = pathname.startsWith("/assets/");
  const relative = isAsset ? pathname.slice("/assets".length) : pathname === "/" ? "/index.html" : pathname;
  const file = safePath(isAsset ? publicRoot : preview, relative);
  if (!file) {
    response.writeHead(404).end("Not found");
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, { "content-type": mime[extname(file)] ?? "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    response.end(body);
  } catch {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
  }
});

const port = Number(process.env.PREVIEW_PORT ?? 4179);
server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`Player Experience V2 preview: http://127.0.0.1:${port}\n`);
});
