import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePush, GROUP_PATTERN, isValidPercent } from "../src/ingest.js";

const makePayload = (observedAt, resetsAt = null) => ({
  v: 1,
  source: "codex-app-server",
  observedAt,
  windows: [{ group: "codex", window: "weekly", usedPercent: 25, resetsAt }],
});

test("parsePush rejects impossible calendar dates and out-of-range times in observedAt", () => {
  const invalid = [
    "2026-02-29T00:00:00Z",
    "2026-02-30T00:00:00Z",
    "2026-02-31T00:00:00Z",
    "2026-04-31T12:00:00Z",
    "2026-06-31T00:00:00Z",
    "2026-09-31T00:00:00Z",
    "2026-11-31T00:00:00Z",
    "1900-02-29T00:00:00Z",
    "2026-00-10T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-01-32T00:00:00Z",
    "2026-01-01T24:00:00Z",
    "2026-01-01T25:00:00Z",
    "2026-01-01T12:60:00Z",
    "2026-01-01T12:00:60Z",
  ];
  for (const ts of invalid) {
    const res = parsePush(makePayload(ts), Date.parse(ts) || Date.UTC(2026, 2, 3, 12));
    assert.deepEqual(res, { error: "Invalid observation time" }, `expected rejection for ${ts}`);
  }
});

test("parsePush rejects impossible calendar dates and out-of-range times in resetsAt", () => {
  const now = Date.UTC(2026, 1, 20, 12, 0);
  const observedAt = new Date(now - 1000).toISOString();
  const invalid = [
    "2026-02-29T00:00:00Z",
    "2026-02-31T00:00:00Z",
    "2026-04-31T00:00:00Z",
    "2026-11-31T23:59:59.500Z",
    "2026-02-20T24:00:00Z",
    "2026-02-20T12:60:00Z",
  ];
  for (const ts of invalid) {
    const res = parsePush(makePayload(observedAt, ts), now);
    assert.deepEqual(res, { error: "Invalid reset time" }, `expected rejection for ${ts}`);
  }
});

test("parsePush accepts valid leap days and UTC fractional seconds", () => {
  const valid = [
    ["2024-02-29T12:00:00Z", Date.UTC(2024, 1, 29, 12, 0, 0)],
    ["2000-02-29T00:00:00Z", Date.UTC(2000, 1, 29, 0, 0, 0)],
    ["2026-01-01T12:34:56.7Z", Date.UTC(2026, 0, 1, 12, 34, 56, 700)],
    ["2026-01-01T12:34:56.78Z", Date.UTC(2026, 0, 1, 12, 34, 56, 780)],
    ["2026-01-01T12:34:56.789Z", Date.UTC(2026, 0, 1, 12, 34, 56, 789)],
    ["2026-01-01T12:34:56.123456Z", Date.UTC(2026, 0, 1, 12, 34, 56, 123)],
  ];
  for (const [ts, expectedMs] of valid) {
    const res = parsePush(makePayload(ts, ts), expectedMs + 1000);
    assert.equal(res.error, undefined, `expected acceptance for ${ts}`);
    assert.equal(res.provider, "codex");
    assert.equal(res.record.fetched_at, expectedMs);
    assert.equal(res.record.groups[0].weekly.resets_at, ts);
  }
});

test("shared ingest validators enforce percentage and group id boundaries", () => {
  for (const ok of [0, 0.1, 50, 99.9, 100]) {
    assert.equal(isValidPercent(ok), true, `expected valid percent ${ok}`);
  }
  for (const bad of [-0.1, 100.1, NaN, Infinity, -Infinity, null, undefined, "50", true]) {
    assert.equal(isValidPercent(bad), false, `expected invalid percent ${String(bad)}`);
  }
  const groupRe = new RegExp(`^${GROUP_PATTERN}$`);
  for (const ok of ["a", "codex", "claude-3.5_sonnet", "a" + "b".repeat(39)]) {
    assert.equal(groupRe.test(ok), true, `expected valid group ${ok}`);
  }
  for (const bad of ["", "-lead", ".lead", "_lead", "Upper", "has space", "a" + "b".repeat(40)]) {
    assert.equal(groupRe.test(bad), false, `expected invalid group ${bad}`);
  }
});
