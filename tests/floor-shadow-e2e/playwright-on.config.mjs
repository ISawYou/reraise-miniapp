import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "shadow-floor.e2e.spec.mjs",
  grepInvert: /@off/,
  reporter: [["list"], ["html", { outputFolder: "playwright-report-e2e-on", open: "never" }]],
  outputDir: "test-results-e2e-on",
  use: { baseURL: "http://127.0.0.1:4181", browserName: "chromium" },
  webServer: {
    command: "npm run start -- -p 4181",
    url: "http://127.0.0.1:4181/login",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: { ...process.env, RERAISE_SHADOW_FLOOR_ENABLED: "true" },
  },
});
