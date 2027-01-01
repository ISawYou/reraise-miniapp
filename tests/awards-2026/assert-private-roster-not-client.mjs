import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(process.cwd(), ".next", "static");
const privateMarkers = [
  "AWARDS_2026_PREPARATION",
  "player_award_preparations",
  "preparedByPlayerId",
  "awards_2026:champion:",
];

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  }));
  return nested.flat();
}

const files = await filesUnder(root);
for (const file of files) {
  const contents = await readFile(file);
  for (const marker of privateMarkers) {
    if (contents.includes(Buffer.from(marker))) {
      throw new Error(`Private AWARDS roster marker was found in client asset ${file}`);
    }
  }
}
console.log(`PASS: checked ${files.length} client assets; no private roster names or recipient keys were bundled`);
