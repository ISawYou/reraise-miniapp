import { expect, test } from "@playwright/test";

const gotoHarness = async (page, viewport) => {
  await page.setViewportSize(viewport);
  await page.goto("/");
  await expect(page.locator('[data-pko-player-actions="p1"]:visible')).toContainText("баунти 6");
  await expect(page.locator("[data-pko-ledger]")).toBeVisible();
};

test("mobile 390x844: entry, re-entry, row KO, void and no horizontal overflow", async ({ page }, testInfo) => {
  await gotoHarness(page, { width: 390, height: 844 });
  await expect(page.locator('.mobile [data-pko-player-actions]').first()).toBeVisible();
  await expect(page.locator('.mobile [data-row="p49"]')).toContainText("Игрок-");
  await page.screenshot({ path: testInfo.outputPath("pko-mobile-390-initial.png"), fullPage: true });

  await page.locator('[data-mobile-player="p46"] [data-pko-entry]').click();
  const firstEntry = JSON.parse(await page.evaluate(() => window.__pkoQA.posts[0])).event.entryId;
  await page.locator('[data-mobile-player="p46"] [data-pko-ko]').click();
  await expect(page.locator('[aria-label="Выбывший вход PKO"]')).toHaveValue(firstEntry);
  await page.locator('[aria-label="Получатель KO"]').selectOption("entry-1");
  let confirmation = "";
  page.once("dialog", async dialog => { confirmation = dialog.message(); await dialog.accept(); });
  await page.getByRole("button", { name: "Записать KO" }).click();
  expect(confirmation).toContain("Кого выбили: Игрок 46");
  expect(confirmation).toContain("Баунти: 6");
  await expect(page.locator('[data-ko-history]')).toContainText("Игрок 01 выбил Игрок 46");

  await page.locator('[data-mobile-player="p46"] [data-pko-entry]').click();
  await expect(page.locator('[data-mobile-player="p46"] [data-pko-player-summary]')).toContainText("Входы 2");
  await page.locator('[data-mobile-player="p47"] [data-pko-entry]').click();
  await page.locator('[data-mobile-player="p47"] [data-pko-ko]').click();
  await page.locator('[aria-label="Получатель KO"]').selectOption("entry-1");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Записать KO" }).click();
  const voidedKo = page.locator('[data-ko-event-id]').filter({ hasText: "Игрок 01 выбил Игрок 47" });
  page.once("dialog", dialog => dialog.accept());
  await voidedKo.getByRole("button", { name: "Отменить KO" }).click();
  await expect(voidedKo).toContainText("Отменён");
  await expect(voidedKo.getByRole("button", { name: "Отменить KO" })).toHaveCount(0);
  await expect(page.locator("[data-pko-ledger] [data-ko-history]")).toBeVisible();
  const widths = await page.evaluate(() => ({ client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  await page.screenshot({ path: testInfo.outputPath("pko-mobile-390-history.png"), fullPage: true });
});

test("desktop 1440x900: shared KO, changing victim clears recipient state, ledger remains scrollable", async ({ page }, testInfo) => {
  await gotoHarness(page, { width: 1440, height: 900 });
  await page.locator('[data-player-id="p1"] [data-pko-ko]').click();
  await expect(page.locator('[aria-label="Выбывший вход PKO"]')).toHaveValue("entry-1");
  await page.locator('[aria-label="Режим нокаута"]').selectOption("shared");
  await page.getByLabel("Получатель совместного KO Игрок 02").check();
  await page.getByLabel("Доля KO Игрок 02").fill("6");
  await page.locator('[aria-label="Выбывший вход PKO"]').selectOption("entry-3");
  await expect(page.locator('[aria-label="Режим нокаута"]')).toHaveValue("single");
  await expect(page.locator('[aria-label="Получатель KO"]')).toHaveValue("");
  await expect(page.getByLabel("Доля KO Игрок 02")).toHaveCount(0);

  await page.locator('[aria-label="Режим нокаута"]').selectOption("shared");
  await page.getByLabel("Получатель совместного KO Игрок 01").check();
  await page.getByLabel("Доля KO Игрок 01").fill("3");
  await page.getByLabel("Получатель совместного KO Игрок 02").check();
  await page.getByLabel("Доля KO Игрок 02").fill("3");
  await expect(page.getByText("Распределено: 6 / 6")).toBeVisible();
  let confirmation = "";
  page.once("dialog", async dialog => { confirmation = dialog.message(); await dialog.accept(); });
  await page.getByRole("button", { name: "Записать KO" }).click();
  expect(confirmation).toContain("Игрок 03");
  expect(confirmation).toContain("Игрок 01: 3 всего");
  expect(confirmation).toContain("Игрок 02: 3 всего");
  await expect(page.locator('[data-ko-history]')).toContainText("Получатели:");
  await expect(page.locator('[data-ko-history]')).toContainText("Игрок 01 — 3 очков");
  await expect(page.locator('[data-ko-history]')).toContainText("Игрок 02 — 3 очков");

  const scrollState = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    pageHeight: document.documentElement.scrollHeight,
    height: window.innerHeight,
    controlsBeforeHistory: (() => {
      const controls = document.querySelector('[aria-label="Режим нокаута"]');
      const history = document.querySelector('[data-ko-history]');
      return !!controls && !!history && !!(controls.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING);
    })(),
  }));
  expect(scrollState.scrollWidth).toBeLessThanOrEqual(scrollState.clientWidth);
  expect(scrollState.pageHeight).toBeGreaterThan(scrollState.height);
  expect(scrollState.controlsBeforeHistory).toBeTruthy();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator('.desktop [data-row="p50"]')).toBeAttached();
  await page.screenshot({ path: testInfo.outputPath("pko-desktop-1440-shared-ko.png"), fullPage: true });
});

test("desktop player row creates first entry and re-entry directly", async ({ page }) => {
  await gotoHarness(page, { width: 1440, height: 900 });
  const first = page.locator('[data-player-id="p46"] [data-pko-entry]');
  await expect(first).toHaveText("Первый вход");
  await first.click();
  await expect(page.locator('[data-player-id="p46"] [data-pko-ko]')).toBeVisible();
  await page.locator('[data-player-id="p46"] [data-pko-ko]').click();
  await page.locator('[aria-label="Получатель KO"]').selectOption("entry-1");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Записать KO" }).click();
  await expect(page.locator('[data-player-id="p46"] [data-pko-entry]')).toHaveText("Повторный вход");
  await page.locator('[data-player-id="p46"] [data-pko-entry]').click();
  await expect(page.locator('[data-player-id="p46"] [data-pko-player-summary]')).toContainText("Входы 2 · баунти 6");
});

test("versioned scoring descriptions and first entry match the assigned PKO rules", async ({ page }, testInfo) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/?rules=rebalance");
    await expect(page.locator("[data-pko-ledger]")).toContainText("10 очков за вход");
    await expect(page.locator('[data-pko-player-actions="p1"]').first()).toContainText("баунти 10");
    const row = viewport.width < 600 ? '[data-mobile-player="p46"]' : '[data-player-id="p46"]';
    await page.locator(`${row} [data-pko-entry]`).click();
    await expect(page.locator(`${row} [data-pko-player-summary]`)).toContainText("баунти 10");
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.locator(`${row} [data-pko-ko]`).click();
    const firstEntryId = JSON.parse(await page.evaluate(() => window.__pkoQA.posts[0])).event.entryId;
    await expect(page.locator('[aria-label="Выбывший вход PKO"]')).toHaveValue(firstEntryId);
    await page.locator('[aria-label="Получатель KO"]').selectOption("entry-1");
    let confirmation = "";
    page.once("dialog", async dialog => { confirmation = dialog.message(); await dialog.accept(); });
    await page.getByRole("button", { name: "Записать KO" }).click();
    expect(confirmation).toContain("Баунти: 10");
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.locator(`${row} [data-pko-entry]`).click();
    await expect(page.locator(`${row} [data-pko-player-summary]`)).toContainText("Входы 2 · баунти 10");
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`pko-rebalanced-${viewport.width}.png`), fullPage: true });
    const layout = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    expect(layout.scroll).toBeLessThanOrEqual(layout.width);
  }
});

test("unavailable ledger keeps entry and KO shortcuts disabled with an explanation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?delayinitial=1");
  await expect(page.locator('[data-mobile-player="p46"] [role="status"]')).toContainText("Журнал PKO загружается");
  await expect(page.locator('[data-mobile-player="p46"] [data-pko-entry]')).toHaveCount(0);
  await page.evaluate(() => window.__pkoQA.resolveGet());
  await expect(page.locator('[data-mobile-player="p46"] [data-pko-entry]')).toHaveText("Первый вход");
});

test("uncertain POST preserves exact retry; conflict requires canonical refresh; older GET cannot regress", async ({ page }) => {
  await gotoHarness(page, { width: 390, height: 844 });
  await page.evaluate(() => window.__pkoQA.setUncertain());
  await page.locator('[data-mobile-player="p46"] [data-pko-entry]').click();
  await expect(page.getByRole("button", { name: "Повторить то же событие" })).toBeVisible();
  const original = await page.evaluate(() => window.__pkoQA.posts[0]);
  await page.getByRole("button", { name: "Обновить" }).click();
  await expect(page.getByRole("button", { name: "Повторить то же событие" })).toBeVisible();
  await page.getByRole("button", { name: "Повторить то же событие" }).click();
  await expect.poll(() => page.evaluate(() => window.__pkoQA.posts.length)).toBe(2);
  expect(await page.evaluate(() => window.__pkoQA.posts[1])).toBe(original);
  await expect(page.locator('[data-mobile-player="p46"] [data-pko-ko]')).toBeVisible();

  await page.evaluate(() => window.__pkoQA.setConflict());
  await page.locator('[data-mobile-player="p47"] [data-pko-entry]').click();
  await expect(page.getByRole("button", { name: "Сверил, продолжить" })).toBeVisible();
  await expect(page.locator('[data-mobile-player="p48"] [role="status"]')).toBeVisible();
  await expect(page.locator('[data-mobile-player="p48"] [data-pko-entry]')).toHaveCount(0);
  await page.getByRole("button", { name: "Сверил, продолжить" }).click();
  await expect(page.locator('[data-mobile-player="p48"] [data-pko-entry]')).toBeEnabled();

  await page.evaluate(() => window.__pkoQA.setDelayGet());
  await page.getByRole("button", { name: "Обновить" }).click();
  await expect.poll(() => page.evaluate(() => window.__pkoQA.delayedGetPending)).toBe(true);
  await page.locator('[data-mobile-player="p49"] [data-pko-entry]').click();
  await expect(page.locator('[data-pko-ledger]')).toContainText("Версия: 47");
  await page.evaluate(() => window.__pkoQA.resolveGet());
  await expect(page.locator('[data-pko-ledger]')).toContainText("Версия: 47");
});

test("finish lost response reconciles, finished and locked ledgers disable row shortcuts", async ({ page }, testInfo) => {
  await gotoHarness(page, { width: 1440, height: 900 });
  await page.goto("/?entries=2");
  await expect(page.locator('.desktop [data-pko-player-actions="p1"]')).toContainText("баунти 6");
  await expect(page.locator('[data-pko-ledger]')).toContainText("Версия: 2");
  await page.locator('[data-player-id="p2"] [data-pko-ko]').click();
  await page.locator('[aria-label="Получатель KO"]').selectOption("entry-1");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Записать KO" }).click();
  await expect(page.getByRole("button", { name: "Начислить и закрыть журнал" })).toBeEnabled();
  await page.evaluate(() => window.__pkoQA.setFinishLostResponse());
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Начислить и закрыть журнал" }).click();
  await expect(page.locator('[data-pko-ledger]')).toContainText("Журнал закрыт");
  await expect(page.locator('.desktop [data-player-id="p1"] [role="status"]')).toContainText("завершён");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Отменить ошибочное закрытие журнала" }).click();
  await expect(page.getByRole("button", { name: "Начислить и закрыть журнал" })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("pko-desktop-finished.png"), fullPage: true });

  await page.goto("/?locked=1");
  await expect(page.locator('[data-mobile-player="p46"] [role="status"]')).toContainText("закрыт");
  await expect(page.locator('[data-pko-ledger]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Начислить и закрыть журнал" })).toHaveCount(0);
});
