import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.js";
import { present } from "../src/ingest.js";
import { MemoryKV } from "../scripts/lib/fixtures.mjs";
import { build, push } from "../collectors/lib.mjs";
import { claudeWindows, observedAt, remember } from "../collectors/claude-statusline.mjs";
import { codexWindows, readRateLimits } from "../collectors/codex.mjs";
import { agyWindows, readUsage } from "../collectors/antigravity.mjs";

// Every value here is invented.
const soon = () => Math.floor(Date.now() / 1000) + 3600;
const makeEnv = () => ({ USAGE: new MemoryKV(), APP_KEY: "app", WIDGET_KEY: "widget", HISTORY_KEY: "history", INGEST_KEY: "ingest" });
const call = (env, path, key, body) => worker.fetch(new Request(`https://example.test${path}`, {
  method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${key}` }, body: typeof body === "string" ? body : JSON.stringify(body) }), env);
const sample = (now = Date.now()) => build("claude-statusline", [{ group: "claude", window: "weekly", usedPercent: 40, resetsAt: new Date(now + 3600000).toISOString() }], now);

test("Claude statusline keeps only rate limits and never fills in a missing window", () => {
  const input = { session_id: "s", workspace: { current_dir: "PRIVATE" }, rate_limits: { five_hour: { used_percentage: 23.5, resets_at: soon() }, spend_limit: { used_percentage: 90, used_usd: 12 } } };
  const windows = claudeWindows(input);
  assert.deepEqual(windows.map((w) => [w.window, w.usedPercent]), [["five_hour", 23.5]]);
  assert.doesNotMatch(JSON.stringify(build("claude-statusline", windows)), /PRIVATE|spend|usd|session_id/);
  for (const empty of [{}, { rate_limits: null }, null]) assert.deepEqual(claudeWindows(empty), []);
  assert.equal(build("claude-statusline", []), null);
  assert.deepEqual(claudeWindows({ rate_limits: { seven_day: { used_percentage: "9", resets_at: "bad" } } }), [{ group: "claude", window: "weekly", usedPercent: null, resetsAt: null }]);
});

test("a re-rendered statusline keeps its first observation time", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pacedex-test-")), cache = join(dir, "seen.json");
  const input = { session_id: "s", cost: { total_api_duration_ms: 10 } };
  const first = await observedAt(input, [], cache, 1000);
  assert.equal(first.repeat, false);
  const retry = await observedAt(input, [], cache, 9000);
  assert.deepEqual([retry.at, retry.repeat], [1000, false], "an unsent reading is retried with its first time");
  await remember(cache, retry, true);
  assert.equal((await observedAt(input, [], cache, 9000)).repeat, true);
  const fresh = await observedAt({ ...input, cost: { total_api_duration_ms: 11 } }, [], cache, 9000);
  assert.deepEqual([fresh.at, fresh.repeat], [9000, false]);
  await rm(dir, { recursive: true });
});

test("Codex windows are chosen by duration, per limit id, without spend or account data", () => {
  const windows = codexWindows({ accountId: "PRIVATE", rateLimits: {}, rateLimitsByLimitId: {
    codex: { primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: soon() }, secondary: { usedPercent: 34, windowDurationMins: 10080, resetsAt: null }, individualLimit: { used: "SPEND" }, credits: { balance: "SPEND" } },
    other_model: { primary: { usedPercent: 101, windowDurationMins: 10080 }, secondary: { usedPercent: 5, windowDurationMins: null } },
  } });
  assert.deepEqual(windows.map((w) => [w.group, w.window, w.usedPercent]), [["codex", "five_hour", 12], ["codex", "weekly", 34], ["other_model", "weekly", null]]);
  assert.doesNotMatch(JSON.stringify(windows), /PRIVATE|SPEND/);
  assert.deepEqual(codexWindows({ rateLimits: { primary: { usedPercent: 1 } } }), []);
  assert.deepEqual(codexWindows(undefined), []);
});

test("Codex collector speaks only the rate-limit read to app-server", async () => {
  const fake = fileURLToPath(new URL("../scripts/lib/fake-app-server.mjs", import.meta.url));
  const result = await readRateLimits(process.execPath, [fake, "ok"]);
  assert.deepEqual(result.methods, ["initialize", "initialized", "account/rateLimits/read"]);
  await assert.rejects(readRateLimits(process.execPath, [fake, "unauthorized"]), /signed in/);
  await assert.rejects(readRateLimits(process.execPath, [fake, "silent"], 300), /timed out/);
});

test("Antigravity default mapping keeps groups apart and leaves unknowns unknown", async () => {
  const data = JSON.parse(await readFile(new URL("../scripts/lib/agy-usage.synthetic.json", import.meta.url), "utf8"));
  const windows = agyWindows(data);
  assert.deepEqual(windows.map((w) => [w.group, w.window, w.usedPercent]), [["demo-alpha-models", "weekly", 25], ["demo-alpha-models", "five_hour", 0],
    ["demo-beta-models", "weekly", 100], ["demo-beta-models", "five_hour", null]]);
  assert.equal(windows[1].resetsAt, "2030-01-01T05:00:00.123Z");
  assert.equal(windows[3].resetsAt, null);
  assert.doesNotMatch(JSON.stringify(build("antigravity-cli", windows)), /Invented|conversation|demo-b-/);
  for (const bad of [{}, { command: {} }, null]) assert.throws(() => agyWindows(bad), /may not be supported/);
  assert.deepEqual(agyWindows({ command: { data: { groups: [] } } }), []);
  const [group] = data.command.data.groups;
  assert.throws(() => agyWindows({ command: { data: { groups: [group, group] } } }), /share a group/);
});

test("Antigravity is only asked for usage when its help lists that command", async () => {
  const fake = fileURLToPath(new URL("../scripts/lib/fake-agy.mjs", import.meta.url));
  assert.equal(agyWindows(JSON.parse(await readUsage(process.execPath, [fake, "ok"]))).length, 4);
  await assert.rejects(readUsage(process.execPath, [fake, "old"]), /no usage command/);
});

test("only the ingest key can write, and it can do nothing else", async () => {
  const env = makeEnv();
  for (const key of ["", "app", "widget", "history", "wrong"]) assert.equal((await call(env, "/api/ingest", key, sample())).status, 401);
  assert.equal(env.USAGE.values.size, 0);
  assert.equal((await call(env, "/api/ingest", "ingest", sample())).status, 200);
  for (const path of ["/api/usage", "/api/history", "/api/widget-key"]) assert.equal((await call(env, path, "ingest")).status, 401);
  assert.equal((await call({ USAGE: env.USAGE }, "/api/ingest", "", sample())).status, 401);
});

test("anything beyond the quota allowlist is refused and nothing is stored", async () => {
  const env = makeEnv(), good = sample(), w = good.windows[0];
  const bad = [{ ...good, token: "SECRET" }, { ...good, windows: [{ ...w, email: "x" }] }, { ...good, source: "other" }, { ...good, windows: [] },
    { ...good, windows: [w, w] }, { ...good, windows: [{ ...w, window: "monthly" }] }, { ...good, windows: [{ ...w, usedPercent: 101 }] },
    { ...good, windows: [{ ...w, resetsAt: "tomorrow" }] }, { ...good, windows: [{ ...w, group: "Not Valid" }] },
    { ...good, observedAt: new Date(Date.now() - 2 * 864e5).toISOString() }, { ...good, observedAt: new Date(Date.now() + 3600000).toISOString() }, "not json"];
  for (const body of bad) assert.equal((await call(env, "/api/ingest", "ingest", body)).status, 400, JSON.stringify(body));
  assert.equal((await call(env, "/api/ingest", "ingest", "x".repeat(5000))).status, 413);
  assert.equal(env.USAGE.values.size, 0);
});

test("older or replayed readings cannot overwrite newer ones; missing and expired stay unknown", async () => {
  const env = makeEnv(), now = Date.now();
  assert.equal((await call(env, "/api/ingest", "ingest", sample(now))).status, 200);
  for (const at of [now, now - 60000]) assert.equal((await call(env, "/api/ingest", "ingest", sample(at))).status, 409);
  const usage = await (await call(env, "/api/usage", "widget")).json();
  assert.equal(usage.claude.fetched_at, now);
  assert.equal(usage.claude.session, null);
  assert.deepEqual(usage.codex, { linked: false });
  const record = { source: "antigravity-cli", fetched_at: now, groups: [
    { id: "old", weekly: { used_percent: 99, resets_at: new Date(now - 1).toISOString() } },
    { id: "live", weekly: { used_percent: 10, resets_at: null } }] };
  assert.equal(present("antigravity", record, now).group, "live");
});

test("collectors refuse plain http to a remote host and report refusal", async () => {
  await assert.rejects(push(sample(), { url: "http://example.test", key: "k" }), /https/);
  await assert.rejects(push(sample(), { url: "https://example.test" }), /Set PACEDEX/);
  await assert.rejects(push(sample(), { url: "https://example.test", key: "k" }, async () => ({ ok: false, status: 401 })), /401/);
});
