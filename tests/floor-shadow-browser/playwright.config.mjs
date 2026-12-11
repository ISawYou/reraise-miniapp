import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "shadow-floor.spec.mjs",
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }], ["junit", { outputFile: "test-results/floor-shadow-junit.xml" }]],
  use: { baseURL: "http://127.0.0.1:4179", browserName: "chromium" },
  webServer: {
    command: "npx vite --config vite.config.ts",
    url: "http://127.0.0.1:4179",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
