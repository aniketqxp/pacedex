// Observations, not a billing ledger. Unknown intervals remain unknown.
const DAY = 864e5, WEEK = 7 * DAY;
const sameReset = (a, b) => a != null && b != null && Math.abs(a - b) <= 5;
export function historySeries(points, view = "days", now = Date.now()) {
  const pts = (Array.isArray(points) ? points : []).filter((p) => Array.isArray(p) && p.length === 5 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] >= 0 && p[1] <= 100 && p[0] * 60000 <= now).sort((a, b) => a[0] - b[0]);
  if (view === "weeks") {
    const weeks = [];
    for (const p of pts) {
      if (!Number.isFinite(p[3]) || p[3] < p[0] - 60 || p[3] - p[0] > 8 * 24 * 60) continue;
      let wk = weeks.find((w) => sameReset(w.reset / 60000, p[3]));
      if (!wk) weeks.push(wk = { at: p[3] * 60000 - WEEK, reset: p[3] * 60000, value: 0 });
      wk.value = Math.max(wk.value, p[1]);
    }
    const out = [];
    for (const wk of weeks.sort((a, b) => a.at - b.at)) {
      const prev = out.at(-1);
      if (prev) for (let t = Math.max(prev.at + WEEK, wk.at - 11 * WEEK); t < wk.at - DAY; t += WEEK) out.push({ at: t, value: null });
      out.push(wk);
    }
    return out.slice(-12);
  }
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  const out = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(midnight); d.setDate(d.getDate() - 13 + i);
    return { at: +d, value: null };
  });
  let high = pts[0]?.[1] ?? 0;
  let activeReset = pts[0]?.[3] ?? null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], at = b[0] * 60000;
    const day = out.findLast((d) => d.at <= at);
    if (b[0] <= a[0]) continue;
    const equal = sameReset(a[3], b[3]);
    // A known reset boundary may start a new total. Missing reset metadata
    // cannot tell us whether a decrease was a reset or a corrected reading.
    const previousHigh = sameReset(activeReset, b[3]) ? high : equal ? a[1] : 0;
    const gain = equal ? Math.max(0, b[1] - previousHigh) : b[1];
    if (b[3] != null) { high = sameReset(activeReset, b[3]) ? Math.max(high, b[1]) : b[1]; activeReset = b[3]; }
    if (!day || (!equal && !(a[3] != null && b[3] != null && b[3] > a[3]))) continue;
    const priorDate = new Date(a[0] * 60000), currentDate = new Date(at);
    if (priorDate.toDateString() !== currentDate.toDateString()) continue;
    day.value = Math.round(((day.value ?? 0) + gain) * 10) / 10;
  }
  return out;
}
