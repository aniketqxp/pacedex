// The only way usage enters PaceDex: a small, strictly allowlisted push from a
// collector on the owner's computer. No provider credential ever reaches here.
export const SOURCES = Object.freeze({ "claude-statusline": "claude", "codex-app-server": "codex", "antigravity-cli": "antigravity" });
export const PROVIDER_IDS = Object.freeze(Object.values(SOURCES));
export const MAX_BODY = 4096;
const MAX_AGE_MS = 864e5, SKEW_MS = 60000;
const WINDOWS = { five_hour: "session", weekly: "weekly" };
export const GROUP_PATTERN = "[a-z0-9][a-z0-9._-]{0,39}";
const GROUP = new RegExp(`^${GROUP_PATTERN}$`);
export const isValidPercent = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;

const exact = (o, keys) => o !== null && typeof o === "object" && !Array.isArray(o)
  && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z$/;
const isoMs = (v) => {
  if (typeof v !== "string") return NaN;
  const m = ISO_UTC.exec(v);
  if (!m) return NaN;
  const year = +m[1], month = +m[2], day = +m[3], hour = +m[4], minute = +m[5], second = +m[6];
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return NaN;
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) return NaN;
  const d = new Date(ms);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
    && d.getUTCHours() === hour && d.getUTCMinutes() === minute && d.getUTCSeconds() === second
    ? ms : NaN;
};

// Returns { provider, record } or { error }. Unknown extra fields are refused
// rather than dropped, so a collector that leaks something finds out at once.
export function parsePush(body, now = Date.now()) {
  if (!exact(body, ["v", "source", "observedAt", "windows"]) || body.v !== 1) return { error: "Invalid payload" };
  if (!Object.hasOwn(SOURCES, body.source)) return { error: "Unknown source" };
  const observed = isoMs(body.observedAt);
  if (!Number.isFinite(observed) || observed > now + SKEW_MS || now - observed > MAX_AGE_MS) return { error: "Invalid observation time" };
  if (!Array.isArray(body.windows) || !body.windows.length || body.windows.length > 16) return { error: "Invalid windows" };
  const groups = new Map();
  for (const w of body.windows) {
    if (!exact(w, ["group", "window", "usedPercent", "resetsAt"]) || typeof w.group !== "string" || !GROUP.test(w.group) || !Object.hasOwn(WINDOWS, w.window)) return { error: "Invalid window" };
    if (w.usedPercent !== null && !isValidPercent(w.usedPercent)) return { error: "Invalid percentage" };
    if (w.resetsAt !== null && !Number.isFinite(isoMs(w.resetsAt))) return { error: "Invalid reset time" };
    const group = groups.get(w.group) || { id: w.group };
    const slot = WINDOWS[w.window];
    if (group[slot]) return { error: "Duplicate window" };
    group[slot] = { used_percent: w.usedPercent, resets_at: w.resetsAt };
    groups.set(w.group, group);
  }
  return { provider: SOURCES[body.source], record: { source: body.source, fetched_at: observed, groups: [...groups.values()] } };
}

// One ring shows one model group, never a blend of several: the provider's own
// id when it has such a group, otherwise the group with the most weekly (then
// 5-hour) usage that hasn't reset.
export function present(provider, record, now = Date.now()) {
  if (!record?.source || !Array.isArray(record.groups)) return { linked: false };
  const live = (w) => w && typeof w.used_percent === "number" && !(Date.parse(w.resets_at) <= now) ? w.used_percent : -1;
  const shown = record.groups.find((g) => g.id === provider)
    || [...record.groups].sort((a, b) => live(b.weekly) - live(a.weekly) || live(b.session) - live(a.session))[0];
  return { linked: true, source: record.source, fetched_at: record.fetched_at, error: null,
    group: shown?.id ?? null, weekly: shown?.weekly ?? null, session: shown?.session ?? null, groups: record.groups };
}
