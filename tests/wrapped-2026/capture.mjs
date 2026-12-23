import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const baseUrl = process.env.PREVIEW_BASE_URL || "http://127.0.0.1:4179";
const out = process.env.SCREENSHOT_DIR || "artifacts/wrapped-2026";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  for (const width of [320, 360, 390, 430, 1440]) {
    const height = width < 500 ? 844 : 1000;
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${width}px: ${error.message}`));
    await page.goto(`${baseUrl}/wrapped/2026?preview=owner&profile=demo-ace`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByLabel("Синтетический профиль").waitFor({ timeout: 30000 });
    await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((portal) => portal.remove()));
    await page.waitForFunction(() => {
      const title = document.querySelector(".wrapped-title");
      return title && Number(getComputedStyle(title).opacity) >= .99;
    });
    const initialLayers = await page.evaluate(() => ({
      lights: document.querySelectorAll(".wrapped-light").length,
      brands: document.querySelectorAll(".wrapped-brand").length,
      introArt: document.querySelectorAll(".wrapped-intro-art").length,
      metricOrbits: document.querySelectorAll(".wrapped-metric-orbit").length,
      welcomeArt: document.querySelectorAll(".wrapped-welcome-art").length,
      afterContent: getComputedStyle(document.querySelector(".wrapped-story"), "::after").content,
    }));
    if (initialLayers.lights || initialLayers.brands || initialLayers.introArt || initialLayers.metricOrbits || initialLayers.welcomeArt || initialLayers.afterContent !== "none") {
      throw new Error(`${width}px: overlapping shared decoration remains: ${JSON.stringify(initialLayers)}`);
    }
    await page.screenshot({ path: `${out}/intro-${width}.png`, fullPage: false });
    await page.getByRole("button", { name: /НОВЫЕ СТОЛЫ/ }).click();
    await page.getByRole("heading", { name: "Ты попробовал 7 форматов" }).waitFor();
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".wrapped-title")).opacity) >= .99);
    const geometry = await page.locator(".wrapped-format-tile").evaluateAll((cards) => cards.map((card) => {
      const tile = card.getBoundingClientRect();
      const artElement = card.querySelector(".wrapped-format-artwork");
      const labelElement = card.querySelector(".wrapped-format-name");
      if (!artElement || !labelElement) return null;
      const art = artElement.getBoundingClientRect();
      const label = labelElement.getBoundingClientRect();
      return { inside: art.left >= tile.left && art.right <= tile.right && art.top >= tile.top && art.bottom <= tile.bottom, separated: art.bottom <= label.top + 1 };
    }));
    if (!geometry.length || geometry.some((item) => !item || !item.inside || !item.separated)) throw new Error(`${width}px: format artwork overlaps or leaves its card: ${JSON.stringify(geometry)}`);
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    if (pageWidth > width) throw new Error(`${width}px: horizontal overflow to ${pageWidth}px`);
    await page.screenshot({ path: `${out}/formats-${width}.png`, fullPage: false });
    await page.getByRole("button", { name: /ТВОЁ ДОСТИЖЕНИЕ ГОДА/ }).click();
    await page.getByRole("heading", { name: "В числе лучших" }).waitFor();
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".wrapped-title")).opacity) >= .99);
    const award = await page.locator(".wrapped-story").innerText();
    if (!award.includes("В числе лучших") || !award.includes("ТОП-5") || !award.includes("побед за год") || award.includes("перцентиль")) throw new Error(`${width}px: award story is missing clear source-backed recognition`);
    const awardBounds = await page.locator(".wrapped-recognition-card").evaluate((card) => {
      const box = card.getBoundingClientRect();
      return { inside: box.left >= 0 && box.right <= innerWidth && box.height > 180, width: box.width };
    });
    if (!awardBounds.inside) throw new Error(`${width}px: recognition card is clipped or too small: ${JSON.stringify(awardBounds)}`);
    await page.screenshot({ path: `${out}/recognition-${width}.png`, fullPage: false });

    const progress = page.locator(".wrapped-progress button");
    await progress.last().click();
    const actions = page.locator(".wrapped-card-actions button");
    await actions.first().waitFor();
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".wrapped-card-actions")).opacity) >= .99);
    if (await actions.count() !== 2 || await page.locator(".wrapped-hint").count() !== 0) throw new Error(`${width}px: final screen has missing actions or a duplicate bottom hint`);
    const finalGeometry = await actions.evaluateAll((buttons) => {
      const boxes = buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
      });
      return { boxes, scrollHeight: document.querySelector(".wrapped-content")?.scrollHeight ?? 0, viewportHeight: innerHeight, viewportWidth: innerWidth };
    });
    if (finalGeometry.boxes.some((box) => box.width < 120 || box.height < 44 || box.left < 0 || box.right > width)) throw new Error(`${width}px: final action is clipped or too small: ${JSON.stringify(finalGeometry)}`);
    const [share, replay] = finalGeometry.boxes;
    if (share && replay && share.left < replay.right && replay.left < share.right && share.top < replay.bottom && replay.top < share.bottom) throw new Error(`${width}px: final actions overlap: ${JSON.stringify(finalGeometry)}`);
    await page.locator(".wrapped-content").evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await page.waitForTimeout(80);
    const bottomBounds = await actions.evaluateAll((buttons) => buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    }));
    if (bottomBounds.some((box) => box.bottom > height - 4 || box.left < 0 || box.right > width)) throw new Error(`${width}px: final actions are not fully reachable at the end of the content: ${JSON.stringify(bottomBounds)}`);
    await page.screenshot({ path: `${out}/outro-${width}.png`, fullPage: false });
    if (width === 320) {
      await page.locator(".wrapped-final-main h2").evaluate((element) => { element.textContent = "Александр Константинопольский с очень длинным именем"; });
      const nameBounds = await page.locator(".wrapped-final-main h2").evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const parent = element.parentElement.getBoundingClientRect();
        return { left: rect.left, right: rect.right, parentLeft: parent.left, parentRight: parent.right, pageWidth: document.documentElement.scrollWidth };
      });
      if (nameBounds.left < nameBounds.parentLeft || nameBounds.right > nameBounds.parentRight + 1 || nameBounds.pageWidth > width) throw new Error(`320px: long player name escapes the final card: ${JSON.stringify(nameBounds)}`);
      await page.screenshot({ path: `${out}/outro-long-name-320.png`, fullPage: false });
    }

    const storyCount = await progress.count();
    for (let slide = 0; slide < storyCount; slide += 1) {
      await progress.nth(slide).click();
      await page.waitForFunction((position) => document.querySelectorAll(".wrapped-progress button")[position]?.getAttribute("aria-current") === "step", slide);
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".wrapped-title")).opacity) >= .99);
      await page.locator(".wrapped-content").evaluate((element) => { element.scrollTop = 0; });
      const slideGeometry = await page.evaluate(() => {
        const story = document.querySelector(".wrapped-story");
        const content = document.querySelector(".wrapped-content");
        const title = document.querySelector(".wrapped-title");
        const hint = document.querySelector(".wrapped-hint");
        const heroArt = document.querySelector(".wrapped-format-hero-art");
        const heroStat = document.querySelector(".wrapped-format-hero-stat");
        const c = content?.getBoundingClientRect();
        const t = title?.getBoundingClientRect();
        const h = hint?.getBoundingClientRect();
        const art = heroArt?.getBoundingClientRect();
        const stat = heroStat?.getBoundingClientRect();
        return {
          id: story?.className,
          content: c && { left: c.left, right: c.right },
          title: t && { left: t.left, right: t.right, top: t.top, bottom: t.bottom },
          hint: h && { top: h.top, bottom: h.bottom },
          heroOverlap: Boolean(art && stat && art.left < stat.right && stat.left < art.right && art.top < stat.bottom && stat.top < art.bottom),
          width: innerWidth,
          pageWidth: document.documentElement.scrollWidth,
          contentWidth: content?.clientWidth ?? 0,
          contentScrollWidth: content?.scrollWidth ?? 0,
          decorations: document.querySelectorAll(".wrapped-light,.wrapped-brand,.wrapped-intro-art,.wrapped-metric-orbit,.wrapped-welcome-art").length,
          afterContent: story ? getComputedStyle(story, "::after").content : "missing",
        };
      });
      if (!slideGeometry.content || !slideGeometry.title || slideGeometry.pageWidth > width || slideGeometry.contentScrollWidth > slideGeometry.contentWidth + 1 ||
          slideGeometry.title.left < slideGeometry.content.left - 1 || slideGeometry.title.right > slideGeometry.content.right + 1 ||
          slideGeometry.decorations || slideGeometry.afterContent !== "none" || slideGeometry.heroOverlap) {
        throw new Error(`${width}px slide ${slide + 1}/${storyCount} has clipped content or decorative overlap: ${JSON.stringify(slideGeometry)}`);
      }
      if (slideGeometry.hint && slideGeometry.hint.top < slideGeometry.title.bottom && slideGeometry.hint.bottom > slideGeometry.title.top) {
        throw new Error(`${width}px slide ${slide + 1}/${storyCount} overlaps its navigation hint`);
      }
      if ([320, 390, 1440].includes(width)) await page.screenshot({ path: `${out}/story-${width}-${slide + 1}.png`, fullPage: false });
    }
    if (width === 320) {
      await progress.nth(1).click();
      await page.waitForFunction(() => document.querySelectorAll(".wrapped-progress button")[1]?.getAttribute("aria-current") === "step");
      const longTournament = await page.evaluate(() => {
        const title = document.querySelector(".wrapped-title");
        const tournament = document.querySelector(".wrapped-first-copy strong");
        if (title) title.textContent = "Первая глава за столом в длинном новогоднем турнире";
        if (tournament) tournament.textContent = "Новогодний турнир с очень длинным названием для проверки карточки";
        const content = document.querySelector(".wrapped-content");
        const story = document.querySelector(".wrapped-story");
        const titleRect = title?.getBoundingClientRect();
        const cardRect = tournament?.getBoundingClientRect();
        return {
          pageWidth: document.documentElement.scrollWidth,
          contentRight: content?.getBoundingClientRect().right ?? 0,
          titleRight: titleRect?.right ?? 0,
          cardRight: cardRect?.right ?? 0,
        };
      });
      if (longTournament.pageWidth > width || longTournament.titleRight > longTournament.contentRight + 1 || longTournament.cardRight > width) throw new Error(`320px: long tournament title overflows its story/card: ${JSON.stringify(longTournament)}`);
      await page.screenshot({ path: `${out}/long-tournament-title-320.png`, fullPage: false });
    }
    await context.close();
  }

  for (const profile of ["demo-tie", "demo-winner", "demo-new", "demo-empty", "demo-no-wins", "demo-collector"]) {
    const context = await browser.newContext({ viewport: { width: 360, height: 844 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${profile}: ${error.message}`));
    await page.goto(`${baseUrl}/wrapped/2026?preview=owner&profile=${profile}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByLabel("Синтетический профиль").waitFor({ timeout: 30000 });
    await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((portal) => portal.remove()));
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".wrapped-title")).opacity) >= .99);
    if (profile === "demo-tie" || profile === "demo-winner") {
      await page.getByRole("button", { name: /ТВОЁ ДОСТИЖЕНИЕ ГОДА/ }).click();
      const card = page.locator(".wrapped-recognition-card");
      await card.waitFor();
      const text = await page.locator(".wrapped-story").innerText();
      const expected = profile === "demo-tie" ? ["В числе лидеров", "ТОП-3", "Делишь первое место"] : ["Настоящий чемпион", "№1", "Единоличное первое место"];
      if (expected.some((value) => !text.includes(value))) throw new Error(`${profile}: recognition is inaccurate: ${text}`);
    } else if (["demo-new", "demo-empty", "demo-no-wins"].includes(profile)) {
      await page.getByRole("button", { name: /ТВОЁ ДОСТИЖЕНИЕ ГОДА/ }).count().then((count) => { if (count > 0) throw new Error(`${profile}: a missing achievement was rendered`); });
    }
    if (await page.evaluate(() => document.documentElement.scrollWidth) > 360) throw new Error(`${profile}: horizontal overflow on mobile`);
    await page.screenshot({ path: `${out}/profile-${profile}.png`, fullPage: false });
    if (profile === "demo-collector") {
      const labels = await page.locator(".wrapped-progress button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? ""));
      const achievementsSlide = labels.findIndex((label) => /ТВОИ ДОСТИЖЕНИЯ/i.test(label));
      if (achievementsSlide < 0) throw new Error("demo-collector: achievements story is missing");
      await page.locator(".wrapped-progress button").nth(achievementsSlide).click();
      const expand = page.locator(".wrapped-expand");
      await expand.first().waitFor();
      await expand.first().click();
      const expanded = await page.locator(".wrapped-achievement-card").evaluateAll((cards) => cards.map((card) => {
        const rect = card.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width };
      }));
      if (expanded.length < 8 || expanded.some((box) => box.left < 0 || box.right > 360) || await page.evaluate(() => document.documentElement.scrollWidth > 360)) {
        throw new Error(`expanded achievements overflow or lost cards: ${JSON.stringify(expanded)}`);
      }
      await page.screenshot({ path: `${out}/expanded-achievements-360.png`, fullPage: false });
    }
    await context.close();
  }
} finally {
  await browser.close();
}
if (errors.length) throw new Error(errors.join("\\n"));
console.log("Wrapped synthetic browser checks passed at 320, 360, 390, 430 and 1440px.");
