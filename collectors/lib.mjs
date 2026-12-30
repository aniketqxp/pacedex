// Shared by the collectors. Only what build() returns ever leaves this computer.
import { readFile } from "node:fs/promises";

export const percent = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
// Providers report Unix seconds or ISO text; anything else is unknown.
export function isoTime(v) {
  const ms = typeof v === "number" ? v * 1000 : typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(ms) && ms > 0 && ms < 8.64e15 ? new Date(ms).toISOString() : null;
}
export const groupId = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+|-+$/g, "").slice(0, 40);
export const build = (source, windows, now = Date.now()) => windows.length
  ? { v: 1, source, observedAt: new Date(now).toISOString(), windows: windows.map(({ group, window, usedPercent, resetsAt }) => ({ group, window, usedPercent, resetsAt })) }
  : null;

export async function loadConfig(env = process.env) {
  let file = {};
  try {
    const text = await readFile(new URL("../.secrets.local", import.meta.url), "utf8");
    file = Object.fromEntries(text.split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  } catch {}
  return { url: env.PACEDEX_URL || file.WORKER_URL, key: env.PACEDEX_INGEST_KEY || file.INGEST_KEY };
}

export async function push(payload, { url, key }, fetchImpl = fetch) {
  if (!url || !key) throw new Error("Set PACEDEX_URL and PACEDEX_INGEST_KEY");
  const target = new URL("/api/ingest", url);
  if (target.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(target.hostname)) throw new Error("PACEDEX_URL must use https");
  const res = await fetchImpl(target, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(payload) });
  if (!res.ok) throw new Error(`PaceDex refused the reading (HTTP ${res.status})`);
}

// --dry-run prints exactly what would be sent and contacts nothing.
export async function deliver(payload, argv = process.argv) {
  if (!payload) return console.error("No quota windows to report; nothing sent.");
  if (argv.includes("--dry-run")) return console.log(JSON.stringify(payload, null, 2));
  await push(payload, await loadConfig());
}
