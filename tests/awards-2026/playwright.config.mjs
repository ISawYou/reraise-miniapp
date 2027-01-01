import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "awards-2026.spec.mjs",
  workers: 1,
  reporter: [["list"], ["html", { outputFolder: "../../playwright-report/awards-2026", open: "never" }]],
  outputDir: "../../test-results/awards-2026",
  use: { baseURL: "http://127.0.0.1:4187", trace: "retain-on-failure" },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 4187",
    url: "http://127.0.0.1:4187/awards-2026-preview",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
