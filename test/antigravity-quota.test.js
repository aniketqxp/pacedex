import test from "node:test";
import assert from "node:assert/strict";
import { decide, testPayloads } from "../src/notify.js";
import { recordHistory, readHistory, setSettings, deleteHistory } from "../src/history.js";

// Invented readings only.
const now = Date.UTC(2026, 11, 30, 19), H = 3600000;
const fmt = { tz: "UTC", hour12: false };
const week = (used) => ({ used_percent: used, resets_at: new Date(now + 3 * 24 * H).toISOString() });
const snap = (groups, extra) => ({ antigravity: { linked: true, fetched_at: now - 60000, weekly: groups[0].weekly, groups, ...extra } });
const on = { services: { claude: false, codex: false, antigravity: true } };
const two = [{ id: "group-a", weekly: week(90) }, { id: "group-b", weekly: week(80) }];

test("Antigravity alerts are opt-in and judged per model group", () => {
  assert.deepEqual(decide({ snapshot: snap(two), now, fmt }), []);
  const due = decide({ snapshot: snap(two), prefs: on, now, fmt });
  assert.deepEqual(due.map((d) => d.service), ["antigravity~group-a", "antigravity~group-b"]);
  assert.deepEqual(due.map((d) => d.payload.title), ["Antigravity · group-a", "Antigravity · group-b"]);
  assert.equal(new Set(due.map((d) => d.payload.tag)).size, 2);
  assert.match(due[1].payload.body, /^80% used/);
  const state = Object.fromEntries(due.map((d) => [d.service, d.state]));
  assert.deepEqual(decide({ snapshot: snap(two), prefs: on, state, now, fmt }), []);
});

test("unknown groups stay silent and a broken connection is reported once, then cleared", () => {
  const unknown = [{ id: "group-a", weekly: week(null) }, { id: "group-b" }];
  assert.deepEqual(decide({ snapshot: snap(unknown), prefs: on, now, fmt }), []);
  assert.doesNotMatch(JSON.stringify(testPayloads(snap(unknown), now, fmt)), /%/);
  const stale = decide({ snapshot: snap(two, { fetched_at: now - 7 * H }), prefs: on, now, fmt });
  assert.deepEqual(stale.map((d) => d.service), ["antigravity"]);
  const fixed = decide({ snapshot: snap(unknown), prefs: on, state: { antigravity: stale[0].state }, now, fmt });
  assert.equal(fixed[0].state.marks.broken, undefined);
});

function memory() {
  const m = new Map();
  return {
    m,
    get: async (k, type) => (m.has(k) ? (type === "json" ? JSON.parse(m.get(k)) : m.get(k)) : null),
    put: async (k, v) => void m.set(k, v),
    delete: async (k) => void m.delete(k),
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
  };
}

test("Antigravity history is opt-in, one series per group, and deletable", async () => {
  const kv = memory(), t = Date.now();
  const usage = (group, used) => ({ group, fetched_at: t, weekly: { used_percent: used, resets_at: new Date(t + 864e5).toISOString() } });
  await recordHistory(kv, "antigravity", usage("group-a", 10));
  assert.equal(kv.m.size, 0);
  // Consent saved before Antigravity existed covers Claude and Codex only.
  await kv.put("history:settings", JSON.stringify({ enabled: true, retentionMonths: 3 }));
  await recordHistory(kv, "antigravity", usage("group-a", 10));
  await recordHistory(kv, "claude", usage("claude", 5));
  assert.deepEqual(Object.keys((await readHistory(kv)).providers), ["claude", "codex"]);
  assert.equal((await readHistory(kv)).providers.claude.length, 1);
  await setSettings(kv, { enabled: true, retentionMonths: 3, antigravity: true });
  await recordHistory(kv, "antigravity", usage("group-a", 10));
  await recordHistory(kv, "antigravity", usage("group-b", 70));
  await recordHistory(kv, "antigravity", usage("group-c", null));
  const { providers } = await readHistory(kv);
  assert.deepEqual(Object.keys(providers).sort(), ["antigravity~group-a", "antigravity~group-b", "claude", "codex"]);
  assert.equal(providers["antigravity~group-a"][0][1], 10);
  assert.equal(providers["antigravity~group-b"][0][1], 70);
  await deleteHistory(kv);
  assert.deepEqual((await readHistory(kv)).providers, { claude: [], codex: [] });
});
