import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  root: fileURLToPath(new URL(".", import.meta.url)),
  resolve: {
    alias: [
      // The mocked component browser harness runs in Vite, not Next.js.
      // Keep Next's server-oriented image loader out of the browser bundle.
      { find: /^next\/image$/, replacement: fileURLToPath(new URL("./next-image-shim.tsx", import.meta.url)) },
      { find: "@", replacement: fileURLToPath(new URL("../..", import.meta.url)) },
    ],
  },
  optimizeDeps: { exclude: ["next/image"] },
  server: { host: "127.0.0.1", port: 4179, strictPort: true },
});
