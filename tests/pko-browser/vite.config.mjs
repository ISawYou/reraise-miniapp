import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const testRoot = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(testRoot, "../..");

export default defineConfig({
  root: testRoot,
  plugins: [react()],
  resolve: { alias: { "@": projectRoot } },
  server: { host: "127.0.0.1", port: 4173, strictPort: true },
});
