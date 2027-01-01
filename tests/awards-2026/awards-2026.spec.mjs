import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const screenshotDir = "artifacts/awards-2026";

test("captures issued award cards and the existing showcase at mobile widths", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true });
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/awards-2026-preview?view=profile");
    await expect(page.getByTestId("profile-awards-2026")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Synthetic Awards Preview" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Витрина достижений" }).locator("img")).toHaveCount(4);
    await expect(page.getByText("Синтетическая номинация чемпиона", { exact: true })).toBeVisible();
    await expect.poll(() => page.locator("img").evaluateAll((images) => images.filter((image) => image.complete && image.naturalWidth > 0).length)).toBeGreaterThanOrEqual(7);
    const layout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      awardCards: [...document.querySelectorAll("[data-testid='profile-awards-2026'] article")].map((node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width };
      }),
    }));
    expect(layout.scrollWidth, `profile overflow at ${width}px`).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.awardCards.length).toBe(3);
    expect(layout.awardCards.every((card) => card.left >= 0 && card.right <= width)).toBe(true);
    if (width === 390) await page.screenshot({ path: `${screenshotDir}/profile-and-showcase-390.png`, fullPage: true });
  }
});

test("shows each award in the one-time congratulations dialog without clipping on phone and desktop", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true });
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/awards-2026-preview?view=celebration");
    const dialog = page.getByRole("dialog", { name: "Тебе вручили награду!" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Синтетические города", { exact: true })).toHaveCount(1);
    await expect(dialog.locator("article")).toHaveCount(3);
    const dialogBounds = await dialog.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: rect.height, clientHeight: node.clientHeight, scrollHeight: node.scrollHeight };
    });
    expect(dialogBounds.top).toBeGreaterThanOrEqual(0);
    expect(dialogBounds.bottom).toBeLessThanOrEqual(viewport.height);
    expect(dialogBounds.clientHeight).toBeLessThanOrEqual(dialogBounds.scrollHeight);
    if (viewport.width === 390) await page.screenshot({ path: `${screenshotDir}/congratulations-390-top.png`, fullPage: true });
    const acknowledge = dialog.getByRole("button", { name: "Посмотреть награду" });
    await acknowledge.scrollIntoViewIfNeeded();
    await expect(acknowledge).toBeVisible();
    if (viewport.width === 390) await page.screenshot({ path: `${screenshotDir}/congratulations-390-actions.png`, fullPage: true });
    else await page.screenshot({ path: `${screenshotDir}/congratulations-desktop.png`, fullPage: true });
  }
});

test("captures the Super Admin preview with prepared, granted, and unresolved states", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true });
  await page.setViewportSize({ width: 430, height: 932 });
  await page.goto("/awards-2026-preview?view=admin");
  await expect(page.getByRole("heading", { name: "AWARDS 2026", exact: true })).toBeVisible();
  await expect(page.locator('[data-award-status="prepared"]')).toHaveCount(2);
  await expect(page.locator('[data-award-status="granted"]')).toHaveCount(1);
  await expect(page.locator('[data-award-status="unresolved"]')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `${screenshotDir}/super-admin-preview-430.png`, fullPage: true });
});

test("shows all four medal artworks on the app background at showcase sizes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/awards-2026-preview?view=artwork");
  await expect(page.getByRole("heading", { name: "Коллекция РЕРЕЙЗ AWARDS 2026" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Коллекция медалей" }).locator('img:not([alt=""])')).toHaveCount(4);
  await expect.poll(() => page.getByRole("region", { name: "Коллекция медалей" }).locator("img").evaluateAll((images) => images.filter((image) => image.complete && image.naturalWidth === 1024).length)).toBe(12);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `${screenshotDir}/artwork-overview-390.png`, fullPage: true });
});

test("previews and saves a synthetic JSON roster without granting an award", async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 932 });
  await page.goto("/awards-2026-preview?view=admin");
  const json = JSON.stringify([{
    awardYear: 2026,
    recipientKey: "awards_2026:team:synthetic-import",
    recipientName: "Synthetic Import Candidate",
    awardKey: "awards_2026_team",
    title: "Synthetic title",
    nomination: "Synthetic nomination",
    description: "Synthetic citation",
    location: null,
  }]);
  await page.getByLabel("Или вставьте JSON").fill(json);
  await page.getByRole("button", { name: "Проверить и показать предпросмотр" }).click();
  await expect(page.getByText("Предпросмотр · награды не вручены")).toBeVisible();
  await expect(page.getByText("Synthetic Import Candidate", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${screenshotDir}/super-admin-import-preview-430.png`, fullPage: true });
  await page.getByRole("button", { name: "Сохранить подготовку · без вручения" }).click();
  await expect(page.getByRole("status")).toContainText("Ничего не вручено.");
});
