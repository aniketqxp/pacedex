import test from "node:test";
import assert from "node:assert/strict";
import { historySeries } from "../public/history-view.js";
const now = Date.UTC(2026, 11, 30, 12), min = now / 60000;
test("daily observation gains handle jitter, resets, corrections and missing days", () => {
  const points = [[min - 120, 10, 0, min + 4000, null], [min - 60, 20, 0, min + 4002, null], [min - 30, 18, 0, min + 4000, null], [min - 10, 3, 0, min + 14080, null]];
  const bars = historySeries(points, "days", now);
  assert.equal(bars.at(-1).value, 13);
  assert.equal(bars.at(-2).value, null);
  assert.ok(historySeries([points[0]], "days", now).every((b) => b.value === null));
  assert.ok(historySeries([[min - 10, 40, null, null, null], [min, 3, null, null, null]], "days", now).every((b) => b.value === null));
});
test("weekly peaks group reset jitter and preserve missed windows", () => {
  const points = [[min - 22000, 20, null, min - 20000, null], [min - 21000, 35, null, min - 19998, null], [min - 100, 12, null, min + 160, null]];
  const bars = historySeries(points, "weeks", now);
  assert.deepEqual(bars.map((b) => b.value), [35, null, 12]);
  assert.equal(historySeries([[min, 1, null, null, null]], "weeks", now).length, 0);
  assert.ok(historySeries([], "days", now).every((b) => b.value === null));
});
test("provider corrections and multi-day gaps do not inflate daily consumption", () => {
  const correction = [[min - 120, 50, null, min + 4000, null], [min - 60, 40, null, min + 4000, null], [min, 50, null, min + 4000, null]];
  assert.equal(historySeries(correction, "days", now).at(-1).value, 0);
  const gap = [[min - 4000, 10, null, min + 4000, null], [min, 50, null, min + 4000, null]];
  assert.ok(historySeries(gap, "days", now).every((b) => b.value === null));
});
test("missing reset metadata does not suppress the next known window's gains", () => {
  const points = [[min - 200, 50, null, min - 100, null], [min - 100, 2, null, null, null], [min - 60, 10, null, min + 9980, null], [min, 20, null, min + 9980, null]];
  assert.equal(historySeries(points, "days", now).at(-1).value, 10);
});
