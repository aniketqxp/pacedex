import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../../public/widget/pacedex.js", import.meta.url), "utf8");
const now = Date.now();
const snapshot = () => ({ claude: { linked: true, fetched_at: now, weekly: { used_percent: 0, resets_at: new Date(now + 864e5).toISOString() } }, codex: { linked: true, fetched_at: now, weekly: { used_percent: 58, resets_at: new Date(now + 864e5).toISOString() } } });

// Runs the real widget against a serializable Scriptable UI, with only invented data.
export async function render({ width = 390, parameter = "", snap = snapshot(), statusCode = 200, fail = false, query = {}, keys, files, assets = false } = {}) {
  const requests = [];
  keys ||= new Map([["pacedex-key", "fake-key"], ["pacedex-base", "https://example.invalid"]]);
  files ||= new Map();
  class Stack {
    constructor() { this.children = []; }
    addStack() { const child = new Stack(); this.children.push(child); return child; }
    addSpacer(length) { this.children.push({ spacer: true, length }); }
    addImage(image) { const child = { image }; this.children.push(child); return child; }
    addText(text) { const child = { text, centerAlignText() { this.centered = true; } }; this.children.push(child); return child; }
    layoutVertically() { this.vertical = true; } centerAlignContent() { this.alignment = "center"; } bottomAlignContent() { this.alignment = "bottom"; } setPadding(...padding) { this.padding = padding; }
  }
  class ListWidget extends Stack { async presentMedium() {} }
  class Size { constructor(width, height) { Object.assign(this, { width, height }); } }
  class DrawContext {
    constructor() { this.operations = []; }
    addPath(path) { this.path = path; } setLineWidth(width) { this.width = width; } setStrokeColor(color) { this.stroke = color.value; } strokePath() { this.operations.push({ path: this.path, width: this.width, stroke: this.stroke }); }
    setFillColor(color) { this.fill = color.value; } fillEllipse(rect) { this.operations.push({ rect, fill: this.fill }); } getImage() { return { size: this.size, operations: this.operations }; }
  }
  class Path { addLines(points) { this.points = points; } closeSubpath() { this.closed = true; } }
  class Color { constructor(value) { this.value = value; } static black() { return new Color("black"); } }
  class Request {
    constructor(url) { this.url = url; requests.push(url); this.response = { statusCode }; }
    async loadJSON() { if (fail) throw Error("offline"); return snap; }
    async loadImage() { if (!assets) throw Error("no assets"); return { asset: this.url.split("/").pop().replace(/\.png$/, "") }; }
  }
  const fm = { joinPath: (_, name) => name, cacheDirectory: () => "", fileExists: (p) => files.has(p), readString: (p) => files.get(p), writeString: (p,v) => files.set(p,v), remove: (p) => files.delete(p), readImage: (p) => files.get(p), writeImage: (p,v) => files.set(p,v) };
  let widget;
  const context = { ListWidget, Size, DrawContext, Path, Color, Request,
    Point: class { constructor(x, y) { Object.assign(this, { x, y }); } }, Rect: class { constructor(x,y,width,height) { Object.assign(this,{x,y,width,height}); } },
    Font: { mediumSystemFont: (size) => ({ weight: "medium", size }), semiboldSystemFont: (size) => ({ weight: "semibold", size }) },
    Device: { screenSize: () => ({ width }) }, args: { queryParameters: query, widgetParameter: parameter },
    Keychain: { contains: (k) => keys.has(k), get: (k) => keys.get(k), set: (k,v) => keys.set(k,v) }, FileManager: { local: () => fm },
    config: { runsInApp: false }, Script: { setWidget: (w) => { widget = w; }, complete() {} },
  };
  await vm.runInNewContext(`(async () => { ${source}\n})()`, context);
  return { widget, requests, files, keys };
}
