// Screenshots for the product page: the real app and Worker on the local
// fixture server, with invented readings only. No provider is contacted.
import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createLocalServer } from "./local-server.mjs";

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
await mkdir(root("site/assets"), { recursive: true });
const { server, env } = await createLocalServer();
await new Promise((done) => server.listen(0, "127.0.0.1", done));

// Two weeks of invented Antigravity observations, one series per model group.
const now = Date.now(), buckets = new Map();
for (const [group, gains] of [["demo-alpha-models", [6, 9, 4, 11, 7, 3, 8, 12, 5, 9, 14, 6, 10, 8]], ["demo-beta-models", [2, 3, 5, 2, 4, 1, 3, 4, 2, 5, 3, 2, 4, 3]]]) {
  let used = 0;
  gains.forEach((gain, i) => {
    if (i % 7 === 0) used = 0;
    const day = now - (13 - i) * 864e5, reset = Math.floor((now - 13 * 864e5 + (Math.floor(i / 7) + 1) * 7 * 864e5) / 6e4);
    for (const [ago, value] of [[2 * 36e5, used], [36e5, (used += gain)]]) {
      const at = day - ago, key = `history:points:antigravity~${group}:${new Date(at).toISOString().slice(0, 7)}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push([Math.floor(at / 6e4), value, null, reset, null]);
    }
  });
}
for (const [key, points] of buckets) await env.USAGE.put(key, JSON.stringify(points));
await env.USAGE.put("history:settings", JSON.stringify({ enabled: true, retentionMonths: 3, antigravity: true }));

const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined) });
const url = `http://127.0.0.1:${server.address().port}/#key=local-demo`;
async function open(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: "reduce", serviceWorkers: "block" });
  await page.goto(url);
  await page.locator(".meter").nth(2).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const desktop = await open(1100, 760);
await desktop.screenshot({ path: root("site/assets/app-desktop.png") });
const phone = await open(390, 844);
await phone.screenshot({ path: root("site/assets/app-mobile.png"), fullPage: true });
await phone.getByRole("button", { name: "History", exact: true }).click();
await phone.locator("#historyProvider").selectOption("antigravity~demo-alpha-models");
await phone.waitForTimeout(600);
// The page captions these crops as sample data; the sticky banner would cover them.
await phone.addStyleTag({ content: '[role="status"][style*="sticky"] { display: none !important }' });
const panels = phone.locator("#historySheet .panel");
await panels.nth(1).screenshot({ path: root("site/assets/history-group.png") });
await panels.nth(0).screenshot({ path: root("site/assets/history-consent.png") });
await browser.close();
server.close();
await copyFile(root("docs/screenshots/widget.png"), root("site/assets/widget.png"));
for (const [from, to] of [["public/fonts/geist.woff2", "geist.woff2"], ["public/fonts/geist-OFL.txt", "geist-OFL.txt"], ["public/logo.svg", "logo.svg"]]) await copyFile(root(from), root(`site/assets/${to}`));
console.log("Captured sample screenshots.");
