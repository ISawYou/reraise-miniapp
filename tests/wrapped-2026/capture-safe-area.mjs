import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:4179";
const output = process.env.SCREENSHOT_DIR ?? "artifacts/wrapped-safe-area";
await fs.mkdir(output, { recursive: true });

const fullWidths = [320, 360, 390, 430];
const cases = [
  ...fullWidths.map((width) => ({ name: `telegram-ios-fullscreen-${width}`, width, height: 844, platform: "ios", mode: "fullscreen", safe: { top: 47, bottom: 34, left: 0, right: 0 }, content: { top: 44, bottom: 0, left: 0, right: 0 } })),
  ...fullWidths.map((width) => ({ name: `telegram-ios-windowed-${width}`, width, height: 844, platform: "ios", mode: "windowed", safe: { top: 47, bottom: 34, left: 0, right: 0 }, content: { top: 40, bottom: 22, left: 0, right: 0 } })),
  ...fullWidths.map((width) => ({ name: `telegram-android-fullscreen-${width}`, width, height: 800, platform: "android", mode: "fullscreen", safe: { top: 24, bottom: 16, left: 0, right: 0 }, content: { top: 48, bottom: 32, left: 0, right: 0 } })),
  ...fullWidths.map((width) => ({ name: `telegram-android-windowed-${width}`, width, height: 800, platform: "android", mode: "windowed", safe: { top: 24, bottom: 16, left: 0, right: 0 }, content: { top: 44, bottom: 24, left: 0, right: 0 } })),
  { name: "telegram-ios-legacy-320", width: 320, height: 844, platform: "ios", mode: "legacy", legacy: true },
  { name: "telegram-ios-legacy-430", width: 430, height: 844, platform: "ios", mode: "legacy", legacy: true },
  { name: "telegram-android-legacy-360", width: 360, height: 800, platform: "android", mode: "legacy", legacy: true },
  { name: "telegram-android-legacy-390", width: 390, height: 800, platform: "android", mode: "legacy", legacy: true },
  ...fullWidths.map((width) => ({ name: `mobile-browser-${width}`, width, height: 844, platform: "browser", mode: "env-fallback" })),
  { name: "desktop-browser-1440", width: 1440, height: 900, platform: "browser", mode: "env-fallback" },
];

const browser = await chromium.launch({ headless: true });
const failures = [];

for (const item of cases) {
  const page = await browser.newPage({ viewport: { width: item.width, height: item.height }, deviceScaleFactor: 1 });
  if (item.platform !== "browser") {
    await page.addInitScript((scenario) => {
      const callbacks = new Map();
      const app = {
        initData: "synthetic-only-not-authentication",
        initDataUnsafe: { user: { id: 1, first_name: "Synthetic" } },
        platform: scenario.platform,
        version: scenario.legacy ? "7.10" : "8.0",
        isFullscreen: scenario.mode === "fullscreen",
        viewportHeight: scenario.height,
        viewportStableHeight: scenario.height,
        ready() {}, expand() {}, requestFullscreen() {}, disableVerticalSwipes() {},
        setBackgroundColor() {}, setHeaderColor() {},
        BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} },
        onEvent(name, handler) {
          const set = callbacks.get(name) ?? new Set();
          set.add(handler);
          callbacks.set(name, set);
        },
        offEvent(name, handler) { callbacks.get(name)?.delete(handler); },
      };
      if (!scenario.legacy) {
        app.safeAreaInset = { ...scenario.safe };
        app.contentSafeAreaInset = { ...scenario.content };
      }
      window.Telegram = { WebApp: app };
      window.__telegramSafeAreaMock = {
        app,
        update(safe, content, fullscreen, height) {
          app.safeAreaInset = { ...safe };
          app.contentSafeAreaInset = { ...content };
          app.isFullscreen = fullscreen;
          app.viewportHeight = height;
          app.viewportStableHeight = height;
          for (const name of ["safeAreaChanged", "contentSafeAreaChanged", "fullscreenChanged", "viewportChanged"]) {
            callbacks.get(name)?.forEach((handler) => handler());
          }
        },
      };
    }, item);
  }

  await page.goto(`${baseUrl}/wrapped/2026?preview=owner&profile=demo-ace`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator(".wrapped-story").waitFor({ timeout: 20000 });
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".wrapped-title")).opacity) >= .99);
  await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((portal) => portal.remove()));
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });

  let nativeInsets;
  if (item.legacy) {
    const top = item.platform === "ios" ? 90 : 56;
    nativeInsets = { top, bottom: 0, left: 0, right: 0, label: `${item.platform.toUpperCase()} · legacy Telegram chrome` };
  } else if (item.platform === "browser") {
    nativeInsets = { top: 0, bottom: 0, left: 0, right: 0, label: "обычный браузер · env() fallback" };
  } else {
    nativeInsets = {
      top: item.safe.top + item.content.top,
      bottom: item.safe.bottom + item.content.bottom,
      left: item.safe.left + item.content.left,
      right: item.safe.right + item.content.right,
      label: `${item.platform.toUpperCase()} · Telegram ${item.mode}`,
    };
  }

  if (!item.legacy && item.platform !== "browser") {
    const nextSafe = item.platform === "ios" ? { top: 41, bottom: 21, left: 0, right: 0 } : { top: 28, bottom: 20, left: 0, right: 0 };
    const nextContent = item.platform === "ios" ? { top: 36, bottom: 12, left: 0, right: 0 } : { top: 42, bottom: 20, left: 0, right: 0 };
    await page.evaluate(({ safe, content, fullscreen, height }) => {
      window.__telegramSafeAreaMock.update(safe, content, fullscreen, height);
    }, { safe: nextSafe, content: nextContent, fullscreen: item.mode !== "fullscreen", height: item.height - 70 });
    await page.waitForTimeout(70);
    nativeInsets = {
      top: nextSafe.top + nextContent.top,
      bottom: nextSafe.bottom + nextContent.bottom,
      left: 0,
      right: 0,
      label: `${item.platform.toUpperCase()} · updated viewport/fullscreen`,
    };
  }

  const geometry = await page.evaluate(() => {
    const rect = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom, right: box.right };
    };
    return {
      progress: rect(".wrapped-progress"), close: rect(".wrapped-close"),
      content: rect(".wrapped-content"), hint: rect(".wrapped-hint"),
      viewportHeight: window.innerHeight,
      appTop: getComputedStyle(document.documentElement).getPropertyValue("--app-top-offset").trim(),
      story: Boolean(document.querySelector(".wrapped-story")),
    };
  });
  const fallbackTop = item.legacy ? (item.platform === "ios" ? 90 : 56) : 0;
  const requiredTop = nativeInsets.top || fallbackTop;
  if (!geometry.story || !geometry.progress || !geometry.close || !geometry.content) failures.push(`${item.name}: Wrapped geometry did not render`);
  if (geometry.progress && geometry.progress.y + 1 < requiredTop + 8) failures.push(`${item.name}: progress overlaps simulated Telegram top chrome (${geometry.progress.y} < ${requiredTop + 8})`);
  if (geometry.close && (geometry.close.y + 1 < requiredTop + 10 || geometry.close.height < 44 || geometry.close.right > item.width - nativeInsets.right - 4)) failures.push(`${item.name}: close control is under Telegram chrome or too small`);
  if (geometry.content && geometry.content.bottom > geometry.viewportHeight - nativeInsets.bottom - 34) failures.push(`${item.name}: story content exceeds the bottom safe area`);
  if (geometry.hint && geometry.hint.bottom > geometry.viewportHeight - nativeInsets.bottom - 10) failures.push(`${item.name}: navigation hint exceeds the bottom safe area`);

  await page.evaluate((insets) => {
    for (const selector of ["[data-native-safe-overlay='top']", "[data-native-safe-overlay='bottom']"]) document.querySelector(selector)?.remove();
    const add = (edge, size, label) => {
      if (!size) return;
      const bar = document.createElement("div");
      bar.dataset.nativeSafeOverlay = edge;
      Object.assign(bar.style, { position: "fixed", [edge]: "0", left: "0", right: "0", height: `${size}px`, zIndex: "9999", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 8px", boxSizing: "border-box", borderColor: "rgba(255,255,255,.32)", borderStyle: "solid", borderWidth: edge === "top" ? "0 0 1px" : "1px 0 0", background: "rgba(12,21,18,.92)", color: "rgba(255,255,255,.8)", font: "10px system-ui, sans-serif", letterSpacing: ".04em", pointerEvents: "none" });
      bar.textContent = label;
      document.body.append(bar);
    };
    add("top", insets.top, `СИМУЛЯЦИЯ TELEGRAM · ${insets.label}`);
    add("bottom", insets.bottom, "системная нижняя safe area");
  }, nativeInsets);

  await page.screenshot({ path: path.join(output, `${item.name}.png`), fullPage: false });

  const progress = page.locator(".wrapped-progress button");
  await progress.last().click();
  const actions = page.locator(".wrapped-card-actions button");
  await actions.first().waitFor();
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector(".wrapped-card-actions")).opacity) >= .99);
  if (await actions.count() !== 2 || await page.locator(".wrapped-hint").count() !== 0) failures.push(`${item.name}: final screen has missing actions or a duplicate bottom hint`);
  await page.locator(".wrapped-content").evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await page.waitForTimeout(80);
  const finalBoxes = await actions.evaluateAll((buttons) => buttons.map((button) => {
    const rect = button.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
  }));
  if (finalBoxes.length !== 2 || finalBoxes.some((box) => box.width < 120 || box.height < 44 || box.left < 0 || box.right > item.width || box.bottom > item.height - nativeInsets.bottom - 4)) {
    failures.push(`${item.name}: final actions overlap or cross the bottom safe area: ${JSON.stringify(finalBoxes)}`);
  }
  if (finalBoxes[0] && finalBoxes[1] && finalBoxes[0].left < finalBoxes[1].right && finalBoxes[1].left < finalBoxes[0].right && finalBoxes[0].top < finalBoxes[1].bottom && finalBoxes[1].top < finalBoxes[0].bottom) {
    failures.push(`${item.name}: final actions overlap: ${JSON.stringify(finalBoxes)}`);
  }
  await page.screenshot({ path: path.join(output, `${item.name}-final.png`), fullPage: false });
  await page.close();
}

await browser.close();
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Captured and checked ${cases.length} synthetic Telegram/browser safe-area layouts.`);
}
