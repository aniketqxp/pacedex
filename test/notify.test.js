import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, itemFor, pct, timeLeft, windowAt, lastWindowBefore } from "../src/notify.js";

const H = 36e5, D = 24 * H;
const fmt = { tz: "UTC", hour12: true };
// Thursday 19:00 UTC, inside the evening window.
const NOW = Date.UTC(2026, 10, 5, 19);
const svc = (used, resetIn, extra = {}) => ({
  linked: true, fetched_at: NOW - 5 * 6e4,
  weekly: { used_percent: used, resets_at: new Date(NOW + resetIn).toISOString() }, ...extra,
});

test("percentages round down, and nonsense reads as nothing", () => {
  assert.equal(pct(99.6), "99%");
  assert.equal(pct(0.4), "under 1%");
  assert.equal(pct(0), "0%");
  for (const bad of [-1, 101, NaN, "50", null]) assert.equal(pct(bad), null);
});

test("time left never overstates", () => {
  assert.equal(timeLeft(47.9 * H), "47 hours");
  assert.equal(timeLeft(2.9 * D), "2 days");
  assert.equal(timeLeft(10 * 6e4), "1 hour");
});

test("sends only in the morning and evening windows", () => {
  assert.equal(windowAt(Date.UTC(2026, 10, 5, 8, 30), "UTC"), "2026-11-05 am");
  assert.equal(windowAt(Date.UTC(2026, 10, 5, 12), "UTC"), null);
  assert.equal(windowAt(NOW, "UTC"), "2026-11-05 pm");
  // 19:00 UTC is 14:00 in Toronto: no window there.
  assert.equal(windowAt(NOW, "America/Toronto"), null);
});

test("running ahead: 80% used two days into the week", () => {
  const item = itemFor("claude", svc(80, 5 * D), NOW);
  assert.equal(item.type, "ahead");
  assert.ok(item.runOut < item.reset - D);
});

test("falling behind: 10% used with two days left", () => {
  assert.equal(itemFor("codex", svc(10, 2 * D), NOW).type, "behind");
});

test("on pace: nothing to say", () => {
  assert.equal(itemFor("claude", svc(50, 3.5 * D), NOW), null);
});

test("stale or expired sign-ins are problems, not pace", () => {
  assert.deepEqual(itemFor("claude", svc(80, 5 * D, { needs_relink: true }), NOW).kind, "relink");
  assert.equal(itemFor("claude", svc(80, 5 * D, { fetched_at: NOW - 7 * H }), NOW).kind, "stale");
});

test("an alert goes out once per week, then stays quiet", () => {
  const snapshot = { claude: svc(80, 5 * D), codex: { linked: false } };
  const first = decide({ snapshot, prefs: {}, state: {}, now: NOW, fmt });
  assert.equal(first.length, 1);
  assert.equal(first[0].payload.title, "Claude Code");
  assert.match(first[0].payload.body, /^80% used, on pace to run out/);
  const state = { claude: first[0].state };
  // Next evening, same week: nothing new.
  assert.deepEqual(decide({ snapshot: { ...snapshot, claude: svc(85, 5 * D, { fetched_at: NOW + D - 6e4 }) }, prefs: {}, state, now: NOW + D, fmt }), []);
});

test("switching a service off silences it", () => {
  const snapshot = { claude: svc(80, 5 * D) };
  assert.deepEqual(decide({ snapshot, prefs: { services: { claude: false } }, now: NOW, fmt }), []);
});

test("the weekly summary waits for the last window before the reset", () => {
  // Reset Friday 09:00 UTC: Thursday evening is the last window an hour before it.
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 6, 9), NOW, "UTC"), true);
  // Reset Saturday 09:00: Friday evening comes later, so not yet.
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 7, 9), NOW, "UTC"), false);
});

test("lastWindowBefore handles half-hour and quarter-hour zones", () => {
  // Asia/Kolkata (UTC+05:30): Thu 08:30 IST = 03:00 UTC; pm opens at 18:00 IST = 12:30 UTC.
  const istAm = Date.UTC(2026, 10, 5, 3, 0);
  assert.equal(windowAt(istAm, "Asia/Kolkata"), "2026-11-05 am");
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 5, 13, 30), istAm, "Asia/Kolkata"), true);  // 19:00 IST exact
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 5, 13, 31), istAm, "Asia/Kolkata"), false); // 19:01 IST (cutoff 18:01 IST > 18:00 IST)
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 5, 14, 0), istAm, "Asia/Kolkata"), false);  // 19:30 IST

  // Asia/Kathmandu (UTC+05:45): Thu 08:30 +05:45 = 02:45 UTC; pm opens at 18:00 +05:45 = 12:15 UTC.
  const nptAm = Date.UTC(2026, 10, 5, 2, 45);
  assert.equal(windowAt(nptAm, "Asia/Kathmandu"), "2026-11-05 am");
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 5, 13, 15), nptAm, "Asia/Kathmandu"), true);  // 19:00 +05:45 exact
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 5, 13, 16), nptAm, "Asia/Kathmandu"), false); // 19:01 +05:45
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 5, 13, 45), nptAm, "Asia/Kathmandu"), false); // 19:30 +05:45
});

test("lastWindowBefore handles DST transitions including 30-min shift", () => {
  // Australia/Lord_Howe falls back 30 min on 2026-04-05 (UTC+11:00 -> UTC+10:30).
  // 2026-04-04 19:00+11:00 = 08:00 UTC (pm window); next am opens 2026-04-05 08:00+10:30 = 2026-04-04 21:30 UTC.
  const lhPm = Date.UTC(2026, 3, 4, 8, 0);
  assert.equal(windowAt(lhPm, "Australia/Lord_Howe"), "2026-04-04 pm");
  assert.equal(lastWindowBefore(Date.UTC(2026, 3, 4, 22, 30), lhPm, "Australia/Lord_Howe"), true);  // 09:00+10:30 exact
  assert.equal(lastWindowBefore(Date.UTC(2026, 3, 4, 22, 31), lhPm, "Australia/Lord_Howe"), false); // 09:01+10:30

  // America/New_York spring-forward on 2026-03-08 (UTC-05:00 -> UTC-04:00).
  // 2026-03-07 19:00 EST = 2026-03-08 00:00 UTC (pm window); next am opens 2026-03-08 08:00 EDT = 12:00 UTC.
  const nyPm = Date.UTC(2026, 2, 8, 0, 0);
  assert.equal(windowAt(nyPm, "America/New_York"), "2026-03-07 pm");
  assert.equal(lastWindowBefore(Date.UTC(2026, 2, 8, 13, 0), nyPm, "America/New_York"), true);  // 09:00 EDT exact
  assert.equal(lastWindowBefore(Date.UTC(2026, 2, 8, 13, 1), nyPm, "America/New_York"), false); // 09:01 EDT

  // America/New_York fall-back on 2026-11-01 (UTC-04:00 -> UTC-05:00).
  const nyFallPm = Date.UTC(2026, 10, 1, 23, 30);
  assert.equal(windowAt(nyFallPm, "America/New_York"), "2026-11-01 pm");
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 2, 14, 0), nyFallPm, "America/New_York"), true);  // 09:00 EST exact
  assert.equal(lastWindowBefore(Date.UTC(2026, 10, 2, 14, 1), nyFallPm, "America/New_York"), false); // 09:01 EST
});

test("decide defers recap to the pm window in Asia/Kolkata and deduplicates it", () => {
  const istFmt = { tz: "Asia/Kolkata", hour12: true };
  const amNow = Date.UTC(2026, 10, 5, 3, 0);    // 08:30 IST
  const pmNow = Date.UTC(2026, 10, 5, 13, 0);   // 18:30 IST
  const resetIso = new Date(Date.UTC(2026, 10, 5, 13, 31)).toISOString(); // 19:01 IST
  const prefs = { ahead: false, behind: false, broken: false, recap: true };
  const makeSnap = (at) => ({ claude: { linked: true, fetched_at: at - 60000, weekly: { used_percent: 42, resets_at: resetIso } } });

  assert.deepEqual(decide({ snapshot: makeSnap(amNow), prefs, state: {}, now: amNow, fmt: istFmt }), []);
  const first = decide({ snapshot: makeSnap(pmNow), prefs, state: {}, now: pmNow, fmt: istFmt });
  assert.equal(first.length, 1);
  assert.match(first[0].payload.body, /^42% used this week\./);
  // Same window / same week: deduplicated.
  assert.deepEqual(decide({ snapshot: makeSnap(pmNow), prefs, state: { claude: first[0].state }, now: pmNow + 30 * 60000, fmt: istFmt }), []);
});
