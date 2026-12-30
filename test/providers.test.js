import test from "node:test";
import assert from "node:assert/strict";
import { PROVIDERS, SUPPORTED_IDS, selectedProviders, windowState, providerState, WEEK_MS, SESSION_MS } from "../public/providers.js";
const now = Date.UTC(2026, 11, 30, 12);
const win = (used_percent, offset) => ({ used_percent, resets_at: new Date(now + offset).toISOString() });
test("registry has the three push-only providers", () => {
  assert.deepEqual(SUPPORTED_IDS, ["claude", "codex", "antigravity"]);
  assert.equal(selectedProviders(["antigravity"])[0].supported, true);
  assert.equal(selectedProviders(["made-up"]).length, PROVIDERS.length);
  assert.equal(providerState(PROVIDERS[2], { availability: "unavailable" }, now), "unavailable");
});
test("both windows preserve true zero, reject missing and invalid numbers, and expire honestly", () => {
  for (const duration of [WEEK_MS, SESSION_MS]) {
    assert.equal(windowState(win(0, duration / 2), duration, now).used, 0);
    assert.equal(windowState(win(99.9, duration / 2), duration, now).used, 99);
    assert.equal(windowState(win(40, duration / 2), duration, now).elapsed, .5);
    for (const bad of [null, undefined, "40", NaN, Infinity, -1, 101]) assert.equal(windowState(win(bad, duration), duration, now).used, null);
    assert.deepEqual(windowState(win(45, -1), duration, now), { used: null, reset: null, state: "expired", elapsed: null });
    assert.equal(windowState(win(45, duration * 3), duration, now).reset, null);
    assert.equal(windowState({ used_percent: 2, resets_at: "bad" }, duration, now).reset, null);
  }
});
test("every supported provider exposes real connection and freshness states", () => {
  for (const prov of PROVIDERS.filter((p) => p.supported)) {
    const p = { linked: true, fetched_at: now };
    assert.equal(providerState(prov, {}, now), "unlinked");
    assert.equal(providerState(prov, { ...p, needs_relink: true }, now), "relink");
    assert.equal(providerState(prov, { ...p, error: "synthetic failure" }, now), "error");
    assert.equal(providerState(prov, { linked: true }, now), "waiting");
    assert.equal(providerState(prov, { ...p, fetched_at: now + 120000 }, now), "waiting");
    assert.equal(providerState(prov, { ...p, fetched_at: now - prov.staleMin * 60000 - 1 }, now), "stale");
    assert.equal(providerState(prov, p, now), "current");
  }
});
