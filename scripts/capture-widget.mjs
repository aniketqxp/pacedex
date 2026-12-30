// Browser rendering of the actual Scriptable layout tree and drawing commands.
// This is deterministic fixture evidence, not a native iOS screenshot.
import { chromium } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { render } from "./lib/scriptable-harness.mjs";
import { createDemoEnv } from "./lib/fixtures.mjs";
import { present } from "../src/ingest.js";
const escape = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const images = {};
for (const name of ["claude", "codex", "bg-dusk"]) images[name] = `data:image/png;base64,${(await readFile(new URL(`../public/widget/${name}.png`, import.meta.url))).toString("base64")}`;
function drawing(img) {
  return `<svg viewBox="0 0 ${img.size.width} ${img.size.height}" xmlns="http://www.w3.org/2000/svg">${img.operations.map((op) => op.path
    ? `<${op.path.closed ? "polygon" : "polyline"} points="${op.path.points.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${escape(op.stroke)}" stroke-width="${op.width}"/>`
    : `<ellipse cx="${op.rect.x + op.rect.width / 2}" cy="${op.rect.y + op.rect.height / 2}" rx="${op.rect.width / 2}" ry="${op.rect.height / 2}" fill="${escape(op.fill)}"/>`).join("")}</svg>`;
}
function html(node, depth = 0) {
  if (node.spacer) return `<div style="${node.length == null ? "flex:1;min-width:0;min-height:0" : `flex:none;width:${node.length}px`}"></div>`;
  if (node.text != null) return `<span style="white-space:nowrap;font-size:${node.font?.size || 13}px;font-weight:${node.font?.weight === "semibold" ? 600 : 500};color:${node.textColor?.value || "white"};line-height:1.15;${node.centered ? "text-align:center;" : ""}">${escape(node.text)}</span>`;
  if (node.image) return `<img src="${images[node.image.asset]}" style="width:${node.imageSize?.width || 18}px;height:${node.imageSize?.height || 18}px">`;
  const css = ["display:flex", "position:relative", "box-sizing:border-box", "flex-shrink:0", `flex-direction:${node.vertical ? "column" : "row"}`,
    `align-items:${node.alignment === "bottom" ? "flex-end" : node.vertical ? "stretch" : "center"}`,
    node.size ? `width:${node.size.width}px;height:${node.size.height}px` : depth === 2 ? "flex:1;height:100%" : depth === 3 ? "height:100%" : "",
    node.spacing ? `gap:${node.spacing}px` : "", node.padding ? `padding:${node.padding.map((n) => n + "px").join(" ")}` : "",
    node.backgroundImage?.asset ? `background:url('${images[node.backgroundImage.asset]}') center/100% 100%` : ""].filter(Boolean).join(";");
  const bg = node.backgroundImage?.operations ? `<div style="position:absolute;inset:0;pointer-events:none">${drawing(node.backgroundImage)}</div>` : "";
  return `<div style="${css}">${bg}${(node.children || []).map((child) => html(child, depth + 1)).join("")}</div>`;
}
const windowsChrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const executablePath = process.env.CHROME_PATH || (existsSync(windowsChrome) ? windowsChrome : undefined);
const browser = await chromium.launch({ executablePath });
const env = await createDemoEnv();
const snap = {};
for (const id of ["claude", "codex", "antigravity"]) snap[id] = present(id, await env.USAGE.get(`usage:${id}`, "json"));
await mkdir(new URL("../docs/screenshots/", import.meta.url), { recursive: true });
for (const [name, width, ww, wh, viewportWidth] of [["widget", 390, 338, 158, 390]]) {
  const { widget } = await render({ width, snap, assets: true });
  const page = await browser.newPage({ viewport: { width: viewportWidth, height: 440 }, deviceScaleFactor: 2 });
  await page.setContent(`<!doctype html><html><head><title>Pacedex widget evidence</title></head><body style="margin:0;background:#111114;color:#F5F5F7;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;display:grid;justify-items:center;align-content:center;min-height:440px;gap:22px"><div style="font-size:14px;text-align:center">Pacedex &middot; Synthetic widget fixture</div><div style="width:${ww}px;height:${wh}px;border-radius:23px;overflow:hidden;background:black">${html(widget)}</div><div style="font-size:12px;color:#8A8A90;text-align:center;max-width:340px">Actual Scriptable code and drawing commands<br>Browser harness &middot; native iOS rendering unverified</div></body></html>`);
  await page.screenshot({ path: fileURLToPath(new URL(`../docs/screenshots/${name}.png`, import.meta.url)) });
  await page.close();
}
await browser.close();
console.log("Captured synthetic Scriptable render evidence at desktop/mobile sizes.");
