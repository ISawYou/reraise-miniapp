import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "pko.spec.mjs",
  outputDir: "../../test-results/pko-browser",
  reporter: [["list"], ["html", { outputFolder: "../../playwright-report/pko-browser", open: "never" }]],
  use: { baseURL: "http://127.0.0.1:4173", trace: "retain-on-failure" },
  webServer: { command: "npx vite --config tests/pko-browser/vite.config.mjs", url: "http://127.0.0.1:4173", reuseExistingServer: !process.env.CI, timeout: 60_000 },
});
