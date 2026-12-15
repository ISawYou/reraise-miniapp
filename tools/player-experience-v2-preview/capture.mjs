import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";

const baseURL = process.env.PREVIEW_URL ?? "http://127.0.0.1:4179";
const output = process.env.PREVIEW_SCREENSHOT_DIR ?? "artifacts/player-experience-v2-preview";
const viewports = [
  { width: 360, height: 800, group: "mobile-sweep" },
  { width: 390, height: 844, group: "mobile-sweep" },
  { width: 430, height: 932, group: "mobile-sweep" },
  { width: 1440, height: 1000, group: "desktop" },
];

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on("pageerror", (error) => { throw error; });
await page.goto(baseURL, { waitUntil: "networkidle" });

async function verifyResponsiveAndAssets(direction, screen, width) {
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  const measurements = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    brokenImages: [...document.images].filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.src),
  }));
  if (measurements.width > measurements.viewport) throw new Error(`Horizontal overflow ${direction}/${screen}/${width}: ${JSON.stringify(measurements)}`);
  if (measurements.brokenImages.length) throw new Error(`Broken images ${direction}/${screen}/${width}: ${measurements.brokenImages.join(", ")}`);
}

const directions = [
  ["card", "A · Premium Player Card"],
  ["showcase", "B · Player Showcase"],
  ["combined", "C · Combined"],
];

for (const [direction, directionLabel] of directions) {
  await page.getByRole("button", { name: directionLabel, exact: true }).click();
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.getByRole("button", { name: "Veteran", exact: true }).click();
    for (const screen of ["home", "own"]) {
      await page.locator(`[data-screen="${screen}"]`).first().click();
      await verifyResponsiveAndAssets(direction, screen, viewport.width);
      await page.screenshot({ path: `${output}/${direction}-${screen}-${viewport.width}.png`, fullPage: true });
    }
  }
  for (const screen of ["public", "collection", "detail", "editor"]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Veteran", exact: true }).click();
    await page.locator(`[data-screen="${screen}"]`).first().click();
    await verifyResponsiveAndAssets(direction, screen, 390);
    await page.screenshot({ path: `${output}/${direction}-${screen}-390.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await verifyResponsiveAndAssets(direction, screen, 1440);
    await page.screenshot({ path: `${output}/${direction}-${screen}-1440.png`, fullPage: true });
  }
  for (const playerState of ["empty", "newbie"]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: playerState === "empty" ? "No rewards" : "One medal" }).click();
    await page.locator('[data-screen="own"]').first().click();
    await verifyResponsiveAndAssets(direction, `own-${playerState}`, 390);
    await page.screenshot({ path: `${output}/${direction}-own-${playerState}-390.png`, fullPage: true });
  }
}

await browser.close();
process.stdout.write(`Captured responsive Player Experience V2 concepts into ${output}\n`);
