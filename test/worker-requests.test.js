import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { MAX_BODY } from "../src/ingest.js";

class TrackingKV {
  map = new Map();
  puts = 0;
  deletes = 0;
  failMessage = null;

  async get(k, type) {
    if (this.failMessage) throw new Error(this.failMessage);
    const v = this.map.get(k);
    return v === undefined ? null : type === "json" ? JSON.parse(v) : v;
  }

  async put(k, v) {
    if (this.failMessage) throw new Error(this.failMessage);
    this.puts++;
    this.map.set(k, v);
  }

  async delete(k) {
    if (this.failMessage) throw new Error(this.failMessage);
    this.deletes++;
    this.map.delete(k);
  }

  async list({ prefix }) {
    if (this.failMessage) throw new Error(this.failMessage);
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}

const makeEnv = (extra = {}) => ({
  USAGE: new TrackingKV(),
  APP_KEY: "app-key",
  WIDGET_KEY: "widget-key",
  INGEST_KEY: "ingest-key",
  HISTORY_KEY: "history-key",
  ...extra,
});

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function makeSyntheticVapid() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { VAPID_PRIVATE_JWK: JSON.stringify(jwk), VAPID_SUBJECT: "mailto:synthetic@example.test" };
}

function makeSyntheticSubscription(endpoint = "https://push.example.test/sub/1") {
  const p256dh = new Uint8Array(65);
  p256dh[0] = 4;
  p256dh.fill(7, 1);
  const auth = new Uint8Array(16).fill(9);
  return { endpoint, expirationTime: null, keys: { p256dh: b64url(p256dh), auth: b64url(auth) } };
}

const sendRaw = (env, path, { method = "POST", key = "app-key", body, headers = {} } = {}) => {
  const init = {
    method,
    headers: { Authorization: `Bearer ${key}`, ...headers },
  };
  if (body !== undefined) {
    init.body = body;
    if (body instanceof ReadableStream) init.duplex = "half";
  }
  return worker.fetch(new Request(`https://example.test${path}`, init), env);
};

test("/api/ingest enforces MAX_BODY in UTF-8 bytes and cancels oversized streams early", async () => {
  const env = makeEnv();

  // 2000 3-byte UTF-8 characters = 2000 JS chars (<= 4096), but 6000+ UTF-8 bytes (> 4096).
  const multiByte = JSON.stringify({ pad: "€".repeat(2000) });
  assert.ok(multiByte.length < MAX_BODY);
  assert.ok(new TextEncoder().encode(multiByte).byteLength > MAX_BODY);
  const resUtf8 = await sendRaw(env, "/api/ingest", { key: "ingest-key", body: multiByte });
  assert.equal(resUtf8.status, 413);
  assert.deepEqual(await resUtf8.json(), { error: "Payload too large" });

  // Streamed body exceeding MAX_BODY stops reading as soon as the limit is crossed.
  let pulls = 0;
  let cancelled = false;
  const chunk = new Uint8Array(1024).fill(97);
  const stream = new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  const resStream = await sendRaw(env, "/api/ingest", { key: "ingest-key", body: stream });
  assert.equal(resStream.status, 413);
  assert.equal(cancelled, true);
  assert.ok(pulls <= 5, `expected bounded stream pulls, got ${pulls}`);

  // Oversized Content-Length fast-fails before pulling any chunk.
  let clPulls = 0;
  const clStream = new ReadableStream({
    pull(controller) {
      clPulls++;
      controller.enqueue(new Uint8Array(16));
    },
  });
  const resCl = await sendRaw(env, "/api/ingest", {
    key: "ingest-key",
    body: clStream,
    headers: { "Content-Length": String(MAX_BODY + 1) },
  });
  assert.equal(resCl.status, 413);
  assert.equal(clPulls, 0);

  // Invalid UTF-8 bytes fail cleanly with 400.
  const resBadUtf8 = await sendRaw(env, "/api/ingest", {
    key: "ingest-key",
    body: new Uint8Array([0xff, 0xfe, 0xfd]),
  });
  assert.equal(resBadUtf8.status, 400);
  assert.deepEqual(await resBadUtf8.json(), { error: "Invalid payload" });

  assert.equal(env.USAGE.puts, 0);
  assert.equal(env.USAGE.deletes, 0);
});

test("all POST routes reject invalid JSON, empty bodies, null, arrays, and primitives without mutating state", async () => {
  const vapid = await makeSyntheticVapid();
  const env = makeEnv(vapid);
  const initialPrefs = { ahead: false, behind: false, broken: true, recap: true, services: { claude: true, codex: false, antigravity: false } };
  env.USAGE.map.set("notify:config", JSON.stringify({ subs: {}, prefs: initialPrefs, fmt: { tz: "UTC", hour12: true } }));
  env.USAGE.map.set("usage:claude", JSON.stringify({ source: "claude-statusline", fetched_at: Date.now(), groups: [] }));

  const routes = [
    ["/api/ingest", "ingest-key"],
    ["/api/history/settings", "app-key"],
    ["/api/unlink", "app-key"],
    ["/api/notify/status", "app-key"],
    ["/api/notify/subscribe", "app-key"],
    ["/api/notify/unsubscribe", "app-key"],
    ["/api/notify/prefs", "app-key"],
    ["/api/notify/test", "app-key"],
  ];
  const malformedBodies = [undefined, "", "{not-json", "null", "[]", "123", '"hello"', "true"];

  for (const [path, key] of routes) {
    for (const body of malformedBodies) {
      const res = await sendRaw(env, path, { key, body });
      assert.equal(res.status, 400, `${path} with ${String(body)}`);
      const payload = await res.json();
      assert.equal(typeof payload.error, "string");
    }
  }

  assert.equal(env.USAGE.puts, 0);
  assert.equal(env.USAGE.deletes, 0);
  assert.deepEqual(JSON.parse(env.USAGE.map.get("notify:config")).prefs, initialPrefs);
  assert.ok(env.USAGE.map.has("usage:claude"));
});

test("notify prefs, status, unsubscribe, subscribe, and test preserve caller contract and reject bad shapes", async () => {
  const vapid = await makeSyntheticVapid();
  const env = makeEnv(vapid);

  // Valid UI status call with {} and with endpoint.
  const statusEmpty = await sendRaw(env, "/api/notify/status", { body: "{}" });
  assert.equal(statusEmpty.status, 200);
  assert.equal((await statusEmpty.json()).subscribed, false);

  // Invalid status calls.
  for (const bad of [{ endpoint: 123 }, { endpoint: "" }, { extra: true }]) {
    const res = await sendRaw(env, "/api/notify/status", { body: JSON.stringify(bad) });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }

  // Genuine max-length subscription payload (~2.3 KB, 2048-char https endpoint) is accepted.
  const longEndpoint = "https://push.example.test/" + "a".repeat(2048 - "https://push.example.test/".length);
  assert.equal(longEndpoint.length, 2048);
  const subPayload = { subscription: makeSyntheticSubscription(longEndpoint), tz: "America/New_York", hour12: false };
  const subRes = await sendRaw(env, "/api/notify/subscribe", { body: JSON.stringify(subPayload) });
  assert.equal(subRes.status, 200);
  assert.equal((await subRes.json()).subscribed, true);

  // Status sees the subscribed phone.
  const statusSub = await sendRaw(env, "/api/notify/status", { body: JSON.stringify({ endpoint: longEndpoint }) });
  assert.equal(statusSub.status, 200);
  assert.equal((await statusSub.json()).subscribed, true);

  // Invalid subscriptions return deliberate 400s (never 500 from atob/URL).
  const putsBeforeBadSub = env.USAGE.puts;
  const badSubs = [
    [{}, "Invalid subscription"],
    [{ subscription: null }, "Invalid subscription"],
    [{ subscription: { endpoint: "http://insecure.example/sub", keys: { p256dh: "a", auth: "b" } } }, "Invalid subscription"],
    [{ subscription: { endpoint: longEndpoint + "x", keys: { p256dh: "a", auth: "b" } } }, "Invalid subscription"],
    [{ subscription: { endpoint: "https://push.example.test/1", keys: { p256dh: "!!!not-base64!!!", auth: "!!!" } } }, "Invalid subscription keys"],
    [{ subscription: { endpoint: "https://push.example.test/1", keys: { p256dh: "AAAA", auth: "BBBB" } } }, "Invalid subscription keys"],
    [{ subscription: makeSyntheticSubscription(), tz: 42 }, "Invalid time zone"],
    [{ subscription: makeSyntheticSubscription(), hour12: "yes" }, "Invalid clock format"],
  ];
  for (const [body, expectedError] of badSubs) {
    const res = await sendRaw(env, "/api/notify/subscribe", { body: JSON.stringify(body) });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(await res.json(), { error: expectedError });
  }
  assert.equal(env.USAGE.puts, putsBeforeBadSub);

  // Oversized subscribe payload (> 8192 bytes) is rejected with 413.
  const hugeSub = await sendRaw(env, "/api/notify/subscribe", {
    body: JSON.stringify({ subscription: makeSyntheticSubscription(), pad: "x".repeat(8200) }),
  });
  assert.equal(hugeSub.status, 413);

  // Valid prefs update (matching UI shape) succeeds.
  const validPrefs = {
    prefs: { ahead: false, behind: true, broken: true, recap: true, services: { claude: true, codex: false, antigravity: true } },
    tz: "UTC",
    hour12: true,
  };
  const prefsRes = await sendRaw(env, "/api/notify/prefs", { body: JSON.stringify(validPrefs) });
  assert.equal(prefsRes.status, 200);
  assert.deepEqual((await prefsRes.json()).prefs, validPrefs.prefs);

  // Malformed prefs payloads are rejected with 400 and do not write KV.
  const putsBeforeBadPrefs = env.USAGE.puts;
  for (const bad of [
    {},
    { prefs: null },
    { prefs: [] },
    { prefs: {} },
    { prefs: { services: {} } },
    { prefs: { ahead: "true" } },
    { prefs: { services: { claude: 1 } } },
    { prefs: { services: { unknown: true } } },
    { prefs: { extra: true } },
    { prefs: { ahead: true }, extra: 1 },
    { prefs: { ahead: true }, tz: 123 },
    { prefs: { ahead: true }, hour12: 0 },
  ]) {
    const res = await sendRaw(env, "/api/notify/prefs", { body: JSON.stringify(bad) });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.equal(env.USAGE.puts, putsBeforeBadPrefs);

  // Unsubscribe with {} does not write KV; unsubscribe with subscribed endpoint removes it.
  const putsBeforeNoopUnsub = env.USAGE.puts;
  const noopUnsub = await sendRaw(env, "/api/notify/unsubscribe", { body: "{}" });
  assert.equal(noopUnsub.status, 200);
  assert.equal(env.USAGE.puts, putsBeforeNoopUnsub);

  const realUnsub = await sendRaw(env, "/api/notify/unsubscribe", { body: JSON.stringify({ endpoint: longEndpoint }) });
  assert.equal(realUnsub.status, 200);
  assert.equal((await realUnsub.json()).subscribed, false);
  assert.equal(env.USAGE.puts, putsBeforeNoopUnsub + 1);

  // Notify test when unsubscribed returns deliberate 400 without calling network.
  const testRes = await sendRaw(env, "/api/notify/test", { body: JSON.stringify({ endpoint: longEndpoint, tz: "UTC", hour12: true }) });
  assert.equal(testRes.status, 400);
  assert.match((await testRes.json()).error, /isn't subscribed/);

  // Valid subscribe/test when VAPID is unset returns deliberate 503.
  const noVapidEnv = makeEnv();
  const subNoVapid = await sendRaw(noVapidEnv, "/api/notify/subscribe", { body: JSON.stringify({ subscription: makeSyntheticSubscription() }) });
  assert.equal(subNoVapid.status, 503);
  assert.match((await subNoVapid.json()).error, /aren't set up/);
  const testNoVapid = await sendRaw(noVapidEnv, "/api/notify/test", { body: "{}" });
  assert.equal(testNoVapid.status, 503);
});

test("method validation, unknown/prototype paths, and key separation are enforced", async () => {
  const env = makeEnv();

  // Wrong methods on known paths return 405 with Allow header without reading oversized bodies.
  const wrongMethods = [
    ["GET", "/api/ingest", "ingest-key", "POST"],
    ["PUT", "/api/ingest", "ingest-key", "POST"],
    ["POST", "/api/usage", "app-key", "GET"],
    ["DELETE", "/api/widget-key", "app-key", "GET"],
    ["POST", "/api/history", "app-key", "GET, DELETE"],
    ["DELETE", "/api/history/settings", "app-key", "GET, POST"],
    ["GET", "/api/unlink", "app-key", "POST"],
    ["GET", "/api/notify/prefs", "app-key", "POST"],
  ];
  for (const [method, path, key, allow] of wrongMethods) {
    const res = await sendRaw(env, path, { method, key });
    assert.equal(res.status, 405, `${method} ${path}`);
    assert.equal(res.headers.get("Allow"), allow);
  }

  // Prototype-key paths return 404, not 405 or 500.
  for (const path of ["/api/toString", "/api/constructor", "/api/__proto__", "/api/nonexistent"]) {
    const res = await sendRaw(env, path, { method: "POST", key: "app-key", body: "{not-json" });
    assert.equal(res.status, 404, path);
  }

  // Key separation remains intact.
  assert.equal((await sendRaw(env, "/api/ingest", { method: "GET", key: "app-key" })).status, 401);
  assert.equal((await sendRaw(env, "/api/usage", { method: "POST", key: "widget-key", body: "{}" })).status, 401);
  assert.equal((await sendRaw(env, "/api/history", { method: "DELETE", key: "history-key" })).status, 401);
  assert.equal((await sendRaw(env, "/api/unlink", { method: "POST", key: "ingest-key", body: '{"provider":"claude"}' })).status, 401);
});

test("unexpected internal exceptions do not leak internal error text", async () => {
  const env = makeEnv();
  env.USAGE.failMessage = "SENSITIVE_INTERNAL_KV_TOKEN";

  const cases = [
    ["GET", "/api/usage", "app-key", undefined, "Internal server error"],
    ["POST", "/api/unlink", "app-key", '{"provider":"claude"}', "Internal server error"],
    ["POST", "/api/notify/status", "app-key", "{}", "Internal server error"],
    ["GET", "/api/history", "app-key", undefined, "History unavailable"],
    ["POST", "/api/ingest", "ingest-key", JSON.stringify({
      v: 1,
      source: "codex-app-server",
      observedAt: new Date().toISOString(),
      windows: [{ group: "codex", window: "weekly", usedPercent: 10, resetsAt: null }],
    }), "Reading not stored"],
  ];
  for (const [method, path, key, body, expected] of cases) {
    const res = await sendRaw(env, path, { method, key, body });
    assert.equal(res.status, 500, `${method} ${path}`);
    const data = await res.json();
    assert.deepEqual(data, { error: expected });
    assert.doesNotMatch(JSON.stringify(data), /SENSITIVE_INTERNAL_KV_TOKEN/);
  }

  // Malformed VAPID_PRIVATE_JWK does not expose SyntaxError details.
  const badVapidEnv = makeEnv({ VAPID_PRIVATE_JWK: "{corrupt-jwk", VAPID_SUBJECT: "mailto:a@example.test" });
  const resVapid = await sendRaw(badVapidEnv, "/api/notify/status", { body: "{}" });
  assert.equal(resVapid.status, 500);
  assert.deepEqual(await resVapid.json(), { error: "Internal server error" });
});
