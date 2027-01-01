// Drives the exhibit and share candidate in a locally installed Chrome (DevTools
// protocol, no dependencies) and writes screenshots to docs/verification/.
// node scripts/verify-exhibit.mjs   (set CHROME to override the browser path)
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const outDir = new URL("docs/verification/", root);
mkdirSync(outDir, { recursive: true });
const chromePath = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";

const types = {
  "/docs/exhibit/index.html": "text/html; charset=utf-8",
  "/docs/share/index.html": "text/html; charset=utf-8",
  "/public/fonts/geist.woff2": "font/woff2",
};
const server = http.createServer((q, r) => {
  if (q.url === "/favicon.ico") return r.writeHead(204).end();
  if (!types[q.url]) return r.writeHead(404).end();
  r.writeHead(200, { "content-type": types[q.url] });
  r.end(readFileSync(new URL("." + q.url, root)));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

// The profile stays inside the project (ignored by git).
const chrome = spawn(chromePath, [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${fileURLToPath(new URL(".verify-profile", root))}`,
  "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
  "--disable-sync", "--disable-extensions", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank",
]);
const wsUrl = await new Promise((resolve, reject) => {
  let log = "";
  chrome.stderr.on("data", (d) => {
    log += d;
    const m = log.match(/ws:\/\/\S+/);
    if (m) resolve(m[0]);
  });
  setTimeout(() => reject(new Error("Chrome did not start")), 20000);
});
const ws = new WebSocket(wsUrl);
await new Promise((r) => (ws.onopen = r));

let nextId = 0, sessionId;
const pending = new Map(), requests = new Set(), problems = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const [ok, fail] = pending.get(m.id);
    pending.delete(m.id);
    return m.error ? fail(new Error(m.error.message)) : ok(m.result);
  }
  if (m.method === "Network.requestWillBeSent") requests.add(m.params.request.url);
  if (m.method === "Network.loadingFailed") problems.push(m.params.errorText);
  if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.exception?.description);
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error") problems.push(m.params.entry.text);
};
const send = (method, params = {}, sid = sessionId) =>
  new Promise((ok, fail) => {
    pending.set(++nextId, [ok, fail]);
    ws.send(JSON.stringify({ id: nextId, method, params, sessionId: sid }));
  });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
sessionId = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
for (const domain of ["Page", "Runtime", "Network", "Log"]) await send(`${domain}.enable`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = async (expression) =>
  (await send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
const check = (ok, what) => { if (!ok) problems.push("FAIL " + what); };

async function press(selector, index, touch) {
  const p = await run(`(()=>{const e=document.querySelectorAll('${selector}')[${index}];e.scrollIntoView({block:'center'});
    const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height}})()`);
  if (touch) {
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", clickCount: 1 });
  }
  await sleep(150);
  return p;
}
async function key(name, code, keyCode, text) {
  await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: name, code, windowsVirtualKeyCode: keyCode, text });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: keyCode });
  await sleep(80);
}
const measure = () => run(`(()=>{const d=document.documentElement,t=[...document.querySelectorAll('#histChart text')];
  const b=t.map(e=>e.getBoundingClientRect()),overlap=[];
  b.forEach((a,i)=>b.forEach((c,j)=>{if(j>i&&Math.min(a.right,c.right)-Math.max(a.left,c.left)>1&&Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top)>2)overlap.push(t[i].textContent+'|'+t[j].textContent)}));
  const s=document.querySelector('#histChart svg');
  return{overflow:d.scrollWidth-d.clientWidth,overlap,textPx:+(11*s.getBoundingClientRect().width/s.viewBox.baseVal.width).toFixed(1),
    outside:b.filter(r=>r.left<0||r.right>d.clientWidth).length}})()`);
const summary = () => run(`document.querySelector('#histSummary').textContent.trim().replace(/\\s+/g,' ')`);
const active = () => run(`document.activeElement.getAttribute('aria-label')+' pressed='+document.activeElement.getAttribute('aria-pressed')`);
async function shot(name, selector) {
  let clip;
  if (selector) clip = await run(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return{x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()`);
  const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, ...(clip && { clip }) });
  writeFileSync(new URL(name + ".png", outDir), Buffer.from(data, "base64"));
}

for (const page of ["exhibit", "share"]) {
  for (const [size, width, height, mobile] of [["desktop", 1280, 900, false], ["390", 390, 844, true], ["320", 320, 700, true]]) {
    if (size === "320" && page === "exhibit") continue;
    const label = `${page}-${size}`;
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    await send("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    await send("Page.navigate", { url: `${origin}/docs/${page}/index.html` });
    await sleep(900);
    if (size !== "320") await shot(label);

    const heights = [];
    for (let i = 0; i < 4; i++) {
      heights.push((await press("#scenarios button", i, mobile)).h);
      check(await run(`document.querySelectorAll('#scenarios button')[${i}].ariaPressed==='true'`), `${label} scenario ${i}`);
      check((await measure()).overflow <= 0, `${label} overflow in scenario ${i}`);
    }
    await press("#scenarios button", 0, mobile);
    for (let provider = 0; provider < 2; provider++) {
      for (let range = 0; range < 2; range++) {
        heights.push((await press("#histProv button", provider, mobile)).h);
        await press("#histRange button", range, mobile);
        const base = await summary();
        const bars = await run(`document.querySelectorAll('[data-hbar]').length`);
        check(bars === (range ? 4 : 7), `${label} bar count ${bars}`);
        let target;
        for (let i = 0; i < bars; i++) {
          target = await press("[data-hbar]", i, mobile);
          check((await summary()) !== base, `${label} select bar ${i}`);
        }
        await press("[data-hbar]", bars - 1, mobile);
        check((await summary()) === base, `${label} deselect`);
        const m = await measure();
        check(m.overflow <= 0 && !m.overlap.length && !m.outside && m.textPx >= 10.9, `${label} chart ${JSON.stringify(m)}`);
        console.log(label, provider, range, "|", base, "| text", m.textPx + "px | bar target", `${target.w.toFixed(0)}x${target.h.toFixed(0)}`);
        if (size !== "320") {
          await run(`document.activeElement.blur()`);
          await shot(`${label}-history-${provider ? "codex" : "claude"}-${range ? "weeks" : "days"}`, ".hist-card");
        }
      }
    }
    console.log(label, "button heights", [...new Set(heights.map(Math.round))].join(","));
  }
}

// Keyboard, on the share page in the weekly view.
await send("Emulation.setTouchEmulationEnabled", { enabled: false });
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `${origin}/docs/share/index.html` });
await sleep(900);
await press("#histRange button", 1, false);
await key("Tab", "Tab", 9);
console.log("Tab   ", await active());
for (const step of [["ArrowRight", 39], ["End", 35], ["ArrowLeft", 37], ["Home", 36]]) {
  await key(step[0], step[0], step[1]);
  console.log(step[0].padEnd(6), await active());
}
await key("Enter", "Enter", 13, "\r");
check((await active()).endsWith("pressed=true"), "Enter selects and keeps focus");
console.log("Enter ", await active(), "|", await summary());
await shot("share-desktop-keyboard-focus", ".hist-card");
await key(" ", "Space", 32, " ");
check((await active()).endsWith("pressed=false"), "Space deselects and keeps focus");
await key("Enter", "Enter", 13, "\r");
await key("Escape", "Escape", 27);
check(!(await summary()).includes("weekly peak"), "Escape clears");

// Resizing redraws the chart at the new width.
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
await sleep(400);
const resized = await measure();
check(resized.textPx >= 10.9 && resized.overflow <= 0, "resize " + JSON.stringify(resized));

// Opened straight from disk.
await send("Page.navigate", { url: new URL("docs/share/index.html", root).href });
await sleep(900);
check((await run(`document.querySelectorAll('.meter-card').length`)) === 2, "file:// render");

console.log("requests", [...requests].map((u) => u.replace(origin, "local").replace(root.href, "file:")));
console.log("problems", problems.length ? problems : "none");
await send("Browser.close", {}, undefined).catch(() => {});
server.close();
process.exit(problems.length ? 1 : 0);
