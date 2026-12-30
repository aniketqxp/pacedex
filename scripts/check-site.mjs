// Renders the product page at desktop and phone widths and checks it.
import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined });
const target = process.argv[2] || new URL("../site/index.html", import.meta.url).href;
for (const [name, width, height] of [["desktop", 1100, 800], ["mobile", 390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height } });
  const bad = [];
  page.on("requestfailed", (r) => bad.push(r.url()));
  page.on("response", (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`));
  const res = await page.goto(target, { waitUntil: "networkidle" });
  const info = await page.evaluate(() => ({ h1: document.querySelector("h1")?.innerText, overflow: document.documentElement.scrollWidth > innerWidth, broken: [...document.images].filter((i) => !i.complete || !i.naturalWidth).map((i) => i.src) }));
  console.log(name, JSON.stringify({ status: res?.status(), ...info, bad }));
  await page.screenshot({ path: `test-results/site-${name}.png`, fullPage: true });
  await page.close();
}
await browser.close();
