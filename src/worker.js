// PaceDex Worker: stores the quota readings pushed by collectors on the owner's
// computer and serves them to the app and widget. It holds no provider
// credential and calls no provider. One deployment serves one person.

import { getSettings, setSettings, validSettings, readHistory, recordHistory, deleteHistory, pruneHistory } from "./history.js";
import { MAX_BODY, PROVIDER_IDS, parsePush, present } from "./ingest.js";
import { sendPush } from "./push.js";
import { DEFAULT_PREFS, SERVICES, decide, safeZone, testPayloads, windowAt } from "./notify.js";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    // The collectors' key can only push readings; the widget's can only read them.
    const keys = url.pathname === "/api/ingest" ? [env.INGEST_KEY]
      : req.method === "GET" && url.pathname === "/api/usage" ? [env.APP_KEY, env.WIDGET_KEY]
      : req.method === "GET" && ["/api/history", "/api/history/export"].includes(url.pathname) ? [env.APP_KEY, env.HISTORY_KEY]
      : [env.APP_KEY];
    if (!keys.some((k) => authorized(req, k))) return json({ error: "unauthorized" }, 401);
    try {
      return await route(req, url.pathname, env);
    } catch (e) {
      if (url.pathname === "/api/history" || url.pathname.startsWith("/api/history/")) return json({ error: "History unavailable" }, 500);
      return json({ error: url.pathname === "/api/ingest" ? "Reading not stored" : String(e.message || e) }, 500);
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(Promise.allSettled([notifyCheck(env), pruneHistory(env.USAGE)]));
  },
};

async function route(req, path, env) {
  if (req.method === "POST" && path === "/api/ingest") return ingest(req, env);
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  switch (`${req.method} ${path}`) {
    case "GET /api/history/settings":
      return json(await getSettings(env.USAGE));
    case "POST /api/history/settings":
      if (!validSettings(body)) return json({ error: "Invalid history settings" }, 400);
      return json(await setSettings(env.USAGE, body));
    case "GET /api/history":
      return json(await readHistory(env.USAGE));
    case "GET /api/history/export":
      return json({ ...(await readHistory(env.USAGE)), schemaVersion: 1, exportedAt: new Date().toISOString() });
    case "DELETE /api/history":
      return json(await deleteHistory(env.USAGE));
    case "GET /api/usage":
      return json(await readSnapshot(env));
    case "GET /api/widget-key":
      return json({ key: env.WIDGET_KEY || null });
    case "POST /api/notify/status":
      return json(await notifyStatus(env, body));
    case "POST /api/notify/subscribe":
      return json(await notifySubscribe(env, body));
    case "POST /api/notify/unsubscribe":
      return json(await notifyUnsubscribe(env, body));
    case "POST /api/notify/prefs":
      return json(await notifyPrefs(env, body));
    case "POST /api/notify/test":
      return json(await notifyTest(env, body));
    case "POST /api/unlink":
      if (!PROVIDER_IDS.includes(body.provider)) return json({ error: "unknown provider" }, 400);
      // Only the reading. Sign-ins left by earlier versions are the owner's to
      // remove (docs/MIGRATION.md); nothing here touches them.
      await env.USAGE.delete(`usage:${body.provider}`);
      return json({ ok: true });
  }
  return json({ error: "not found" }, 404);
}

// ---------- readings ----------

async function ingest(req, env) {
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: "Payload too large" }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: "Invalid payload" }, 400); }
  const { provider, record, error } = parsePush(body);
  if (error) return json({ error }, 400);
  const prev = await env.USAGE.get(`usage:${provider}`, "json");
  // A delayed or replayed push never replaces a newer reading.
  if (prev?.source && prev.fetched_at >= record.fetched_at) return json({ error: "Older than the stored reading" }, 409);
  await env.USAGE.put(`usage:${provider}`, JSON.stringify(record));
  const readings = provider === "antigravity"
    ? record.groups.map((g) => ({ ...g, group: g.id, fetched_at: record.fetched_at }))
    : [present(provider, record)];
  // One at a time: each write checks collection is still on.
  for (const reading of readings) await recordHistory(env.USAGE, provider, reading).catch(() => {});
  return json({ ok: true });
}

async function readSnapshot(env) {
  const out = {};
  for (const p of PROVIDER_IDS) out[p] = present(p, await env.USAGE.get(`usage:${p}`, "json"));
  return out;
}

// ---------- notifications ----------
// notify:config holds the phones subscribed, the switches and the user's time
// zone, and changes only when the user does something. notify:state holds what
// has been sent, and is written only when something is, so the 10-minute cron
// costs reads, not writes.

const MAX_SUBS = 10;

// The public key is read off the private JWK (its x and y), so the pair can
// never drift apart. Apple's push service insists on a subject.
function vapidOf(env) {
  if (!env.VAPID_PRIVATE_JWK || !env.VAPID_SUBJECT) return null;
  const privateJwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  const publicKey = b64url(new Uint8Array([4, ...unb64url(privateJwk.x), ...unb64url(privateJwk.y)]));
  return { publicKey, privateJwk, subject: env.VAPID_SUBJECT };
}

async function loadNotify(env) {
  const cfg = (await env.USAGE.get("notify:config", "json")) || {};
  return { subs: cfg.subs || {}, prefs: cleanPrefs(cfg.prefs), fmt: cfg.fmt || { tz: "UTC", hour12: true } };
}

const saveNotify = (env, cfg) => env.USAGE.put("notify:config", JSON.stringify(cfg));

// Only known switches, only booleans; anything else falls back to the default.
function cleanPrefs(p = {}) {
  const bool = (v, d) => (typeof v === "boolean" ? v : d);
  const out = { services: {} };
  for (const k of ["ahead", "behind", "broken", "recap"]) out[k] = bool(p?.[k], DEFAULT_PREFS[k]);
  for (const s of SERVICES) out.services[s] = bool(p?.services?.[s], DEFAULT_PREFS.services[s]);
  return out;
}

// The phone reports its zone and clock style each time it talks to us, so
// travelling or switching to 24-hour time carries over.
function cleanFmt(body, prev) {
  return {
    tz: typeof body.tz === "string" && body.tz.length < 64 ? safeZone(body.tz) : prev.tz,
    hour12: typeof body.hour12 === "boolean" ? body.hour12 : prev.hour12,
  };
}

async function subId(endpoint) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return b64url(new Uint8Array(hash)).slice(0, 22);
}

function cleanSub(s) {
  let url;
  try { url = new URL(s?.endpoint); } catch { throw new Error("Invalid subscription"); }
  if (url.protocol !== "https:" || s.endpoint.length > 2048) throw new Error("Invalid subscription");
  const p256dh = unb64url(String(s.keys?.p256dh || "")), auth = unb64url(String(s.keys?.auth || ""));
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) throw new Error("Invalid subscription keys");
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

async function notifyStatus(env, { endpoint }) {
  const cfg = await loadNotify(env);
  const subscribed = typeof endpoint === "string" && !!cfg.subs[await subId(endpoint)];
  return { publicKey: vapidOf(env)?.publicKey || null, prefs: cfg.prefs, subscribed };
}

async function notifySubscribe(env, body) {
  if (!vapidOf(env)) throw new Error("Notifications aren't set up on the server yet");
  const sub = cleanSub(body.subscription);
  const cfg = await loadNotify(env);
  cfg.subs[await subId(sub.endpoint)] = { ...sub, added: Date.now() };
  // Old phones never unsubscribe; keep the newest few.
  const ids = Object.keys(cfg.subs).sort((a, b) => cfg.subs[b].added - cfg.subs[a].added);
  for (const id of ids.slice(MAX_SUBS)) delete cfg.subs[id];
  cfg.fmt = cleanFmt(body, cfg.fmt);
  await saveNotify(env, cfg);
  return { prefs: cfg.prefs, subscribed: true };
}

async function notifyUnsubscribe(env, { endpoint }) {
  const cfg = await loadNotify(env);
  if (typeof endpoint === "string") delete cfg.subs[await subId(endpoint)];
  await saveNotify(env, cfg);
  return { subscribed: false };
}

async function notifyPrefs(env, body) {
  const cfg = await loadNotify(env);
  cfg.prefs = cleanPrefs({ ...cfg.prefs, ...body.prefs, services: { ...cfg.prefs.services, ...body.prefs?.services } });
  cfg.fmt = cleanFmt(body, cfg.fmt);
  await saveNotify(env, cfg);
  return { prefs: cfg.prefs };
}

// Sends to the phone that asked only, and touches none of the weekly counts.
async function notifyTest(env, body) {
  const vapid = vapidOf(env);
  if (!vapid) throw new Error("Notifications aren't set up on the server yet");
  const cfg = await loadNotify(env);
  const id = typeof body.endpoint === "string" ? await subId(body.endpoint) : null;
  if (!id || !cfg.subs[id]) throw new Error("This phone isn't subscribed. Turn notifications off and on again.");
  cfg.fmt = cleanFmt(body, cfg.fmt);
  // One per linked service, exactly as the real ones would arrive.
  for (const payload of testPayloads(await readSnapshot(env), Date.now(), cfg.fmt)) {
    const status = await sendPush(cfg.subs[id], payload, vapid, { ttl: 600 });
    if (status === 404 || status === 410) {
      delete cfg.subs[id];
      await saveNotify(env, cfg);
      throw new Error("This phone's subscription has expired. Turn notifications off and on again.");
    }
    if (status < 200 || status > 299) throw new Error(`The push service refused it (HTTP ${status})`);
  }
  return { ok: true };
}

async function notifyCheck(env) {
  const vapid = vapidOf(env);
  if (!vapid) return;
  const cfg = await loadNotify(env);
  const now = Date.now();
  // Outside the morning and evening windows there's nothing more to read.
  if (!Object.keys(cfg.subs).length || !windowAt(now, cfg.fmt.tz)) return;
  const [snapshot, state] = await Promise.all([readSnapshot(env), env.USAGE.get("notify:state", "json")]);
  const due = decide({ snapshot, prefs: cfg.prefs, state: state || {}, now, fmt: cfg.fmt });
  if (!due.length) return;
  // Each service is sent and recorded on its own. Nothing is marked as sent
  // unless some phone accepted it; a failure is retried on the next run, with
  // the wording worked out afresh.
  const next = { ...state };
  let changed = false;
  for (const { service, payload, state: st } of due) {
    if (payload && !(await pushAll(env, cfg, payload, vapid))) continue;
    next[service] = st;
    changed = true;
  }
  if (changed) await env.USAGE.put("notify:state", JSON.stringify(next));
}

async function pushAll(env, cfg, payload, vapid) {
  let delivered = 0, dropped = false;
  for (const [id, sub] of Object.entries(cfg.subs)) {
    try {
      const status = await sendPush(sub, payload, vapid);
      if (status >= 200 && status < 300) delivered++;
      else if (status === 404 || status === 410) { delete cfg.subs[id]; dropped = true; }
      else console.log(`push to ${new URL(sub.endpoint).host} failed: HTTP ${status}`);
    } catch (e) {
      console.log(`push failed: ${e.message || e}`);
    }
  }
  if (dropped) await saveNotify(env, cfg);
  return delivered > 0;
}

function authorized(req, want = "") {
  const given = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!want || given.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= given.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

function b64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(s) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
