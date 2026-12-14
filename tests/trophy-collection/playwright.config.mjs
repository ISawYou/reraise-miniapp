import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "trophy-collection.spec.mjs",
  workers: 1,
  reporter: [["list"], ["html", { outputFolder: "../../playwright-report/trophy-collection", open: "never" }]],
  outputDir: "../../test-results/trophy-collection",
  use: { baseURL: "http://127.0.0.1:3035", trace: "retain-on-failure" },
  webServer: {
    command: "node .next/standalone/server.js",
    url: "http://127.0.0.1:3035",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    cwd: "../..",
    env: {
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: "3035",
      DATABASE_PROVIDER: process.env.DATABASE_PROVIDER,
      DATABASE_URL: process.env.DATABASE_URL,
      SESSION_SECRET: process.env.SESSION_SECRET,
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      NEXT_PUBLIC_TELEGRAM_BOT_ID: process.env.NEXT_PUBLIC_TELEGRAM_BOT_ID,
      RERAISE_WINTER_EDITION: process.env.RERAISE_WINTER_EDITION,
    },
  },
});
