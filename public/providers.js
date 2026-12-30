// Public display registry. Adding a display entry never enables a data adapter.
export const PROVIDERS = Object.freeze([
  { id: "claude", name: "Claude Code", supported: true, aura: "var(--claude)", staleMin: 60,
    stops: ["#A8482C", "#D97757", "#F2A27F"], dim: "#3A221A", line: "#8A4A34" },
  { id: "codex", name: "Codex", supported: true, aura: "var(--codex-b)", staleMin: 120,
    stops: ["#3941FF", "#7A9DFF", "#B1A7FF"], dim: "#232B4A", line: "#5466B0" },
  { id: "antigravity", name: "Antigravity", supported: true, alertsOptIn: true, aura: "#2BB3A3", staleMin: 60,
    stops: ["#0F766E", "#2BB3A3", "#8CE0D0"], dim: "#14302D", line: "#2C6F66" },
]);
export const SUPPORTED_IDS = Object.freeze(PROVIDERS.filter((p) => p.supported).map((p) => p.id));
export const WEEK_MS = 7 * 864e5, SESSION_MS = 5 * 36e5;

export function selectedProviders(ids) {
  if (!Array.isArray(ids)) return PROVIDERS;
  const shown = PROVIDERS.filter((p) => ids.includes(p.id));
  return shown.length ? shown : PROVIDERS;
}

// Unknown, expired and invalid windows never become a fabricated zero.
export function windowState(value, duration, now = Date.now()) {
  const used = value?.used_percent;
  const pct = typeof used === "number" && Number.isFinite(used) && used >= 0 && used <= 100 ? Math.floor(used) : null;
  const reset = Date.parse(value?.resets_at);
  if (Number.isFinite(reset) && reset <= now) return { used: null, reset: null, state: "expired", elapsed: null };
  const validReset = Number.isFinite(reset) && reset - now <= duration + 36e5;
  return { used: pct, reset: validReset ? reset : null, state: pct == null ? "unknown" : "available",
    elapsed: validReset ? Math.max(0, 1 - (reset - now) / duration) : null };
}

export function providerState(prov, p = {}, now = Date.now()) {
  if (!prov.supported || p.availability === "unavailable") return "unavailable";
  if (!p.linked) return "unlinked";
  if (p.needs_relink) return "relink";
  if (p.error) return "error";
  if (!Number.isFinite(p.fetched_at) || p.fetched_at > now + 6e4) return "waiting";
  if (now - p.fetched_at > prov.staleMin * 6e4) return "stale";
  return "current";
}
