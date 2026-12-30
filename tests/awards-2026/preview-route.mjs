import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const routeDir = join(process.cwd(), "app", "awards-2026-preview");
const routeFile = join(routeDir, "page.tsx");
const operation = process.argv[2];

if (operation === "install") {
  await mkdir(routeDir, { recursive: false });
  await writeFile(routeFile, 'import { Awards2026PreviewClient } from "@/tests/awards-2026/PreviewClient";\nexport const dynamic = "force-dynamic";\nexport default function Page() { return <Awards2026PreviewClient />; }\n', { flag: "wx" });
} else if (operation === "remove") {
  await unlink(routeFile).catch((error) => { if (error.code !== "ENOENT") throw error; });
  await rmdir(routeDir).catch((error) => { if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY") throw error; });
} else {
  throw new Error("usage: preview-route.mjs install|remove");
}
