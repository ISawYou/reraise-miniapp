import { readdir, readFile, access } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const failures = [];
const retiredEnvironment = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "VERCEL",
  "VERCEL_URL",
];

async function exists(file) {
  try {
    await access(path.join(root, file));
    return true;
  } catch {
    return false;
  }
}

async function walk(dir) {
  const entries = await readdir(path.join(root, dir), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(relative)));
    else files.push(relative);
  }
  return files;
}

function assert(condition, message) {
  if (!condition) failures.push(message);
}

const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
assert(!packageJson.dependencies?.["@supabase/supabase-js"], "Supabase SDK remains a runtime dependency");
assert(!packageJson.devDependencies?.["@supabase/supabase-js"], "Supabase SDK remains a development dependency");

const repositoryFiles = await walk("lib/repositories");
assert(
  !repositoryFiles.some((file) => path.basename(file).startsWith("Supabase") && file.endsWith("Repository.ts")),
  "Supabase repository adapters remain in the active repository tree",
);
for (const file of repositoryFiles.filter((file) => file.endsWith("/index.ts"))) {
  const source = await readFile(path.join(root, file), "utf8");
  assert(
    !/import\s+\{\s*Supabase\w+/.test(source),
    `${file} still imports a Supabase adapter`,
  );
  assert(!source.includes("usePostgres"), `${file} still contains a provider selector`);
}

for (const dir of ["app", "components", "features", "lib"]) {
  for (const file of await walk(dir)) {
    if (!/\.(?:ts|tsx|js|jsx|mjs)$/.test(file)) continue;
    const source = await readFile(path.join(root, file), "utf8");
    assert(
      !/(?:from\s*["']@supabase\/supabase-js|from\s*["']@\/lib\/supabase|from\s*["']@\/lib\/database\/supabase)/.test(source),
      `${file} imports a retired database client`,
    );
  }
}

const activeConfigFiles = [
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.override.yml",
  ...(await walk(".github/workflows")).filter(
    (file) => !file.endsWith("legacy-infrastructure-verification.yml"),
  ),
];
for (const file of activeConfigFiles) {
  const source = await readFile(path.join(root, file), "utf8");
  for (const name of retiredEnvironment) {
    assert(!new RegExp(`^\\s*${name}\\s*:`, "m").test(source), `${file} still configures retired variable ${name}`);
  }
}

for (const dir of [".github/workflows", "tests"]) {
  for (const file of await walk(dir)) {
    if (!/\.(?:yml|yaml|mjs|js|ts)$/.test(file)) continue;
    const source = await readFile(path.join(root, file), "utf8");
    assert(
      !/(?:NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)\s*[:=]/.test(source),
      `${file} still injects a retired Supabase environment variable`,
    );
  }
}

assert(await exists("lib/repositories/avatar-storage/LocalAvatarStorageRepository.ts"), "Local avatar repository is missing");
const compose = await readFile(path.join(root, "docker-compose.yml"), "utf8");
assert(compose.includes("./storage:/app/public/storage"), "Persistent local avatar mount is missing from production Compose");
assert(compose.includes("/api/health"), "Production Compose health check is missing");
assert(!(await exists("public/vercel.svg")), "Obsolete Vercel asset remains");
assert(!(await exists("vercel.json")), "Obsolete Vercel project configuration remains");
assert(!(await exists(".vercel")), "Local Vercel project configuration remains");

for (const name of retiredEnvironment) {
  if (process.env[name]) failures.push(`Retired environment variable ${name} is set`);
}

if (failures.length) {
  console.error(failures.map((failure) => `FAIL: ${failure}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log("PASS: PostgreSQL-only runtime, retired provider variables absent, local storage and production health configuration preserved.");
}
