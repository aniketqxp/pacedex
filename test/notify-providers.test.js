import test from "node:test";
import assert from "node:assert/strict";
import { reading, decide, testPayloads, DEFAULT_PREFS, SERVICES } from "../src/notify.js";
const now = Date.UTC(2026, 11, 30, 19), H = 3600000;
const fmt = { tz: "UTC", hour12: false };
const p = () => ({ linked: true, fetched_at: now - 60000, weekly: { used_percent: 80, resets_at: new Date(now + 5 * 24 * H).toISOString() } });
test("notification registry includes only existing supported providers", () => {
  assert.deepEqual(SERVICES, ["claude", "codex", "antigravity"]);
  assert.deepEqual(DEFAULT_PREFS.services, { claude: true, codex: true, antigravity: false });
  assert.deepEqual(decide({ snapshot: { antigravity: p() }, now, fmt }), []);
});
test("failed, future, malformed, expired and stale readings cannot generate pace or misleading test usage", () => {
  for (const provider of SERVICES) {
    for (const bad of [{ error: "synthetic" }, { fetched_at: now + 120000 }, { fetched_at: "future" }, { fetched_at: now - 3 * H }, { weekly: { used_percent: 80, resets_at: new Date(now - 1).toISOString() } }]) {
      const value = { ...p(), ...bad };
      assert.equal(reading(value, provider, now), null);
      assert.deepEqual(decide({ snapshot: { [provider]: value }, now, fmt }), []);
      assert.doesNotMatch(JSON.stringify(testPayloads({ [provider]: value }, now, fmt)), /80%/);
    }
    assert.equal(reading(p(), provider, now).used, 80);
  }
});
