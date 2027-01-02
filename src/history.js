// Compact, opt-in usage history. No raw provider data is stored here.
import { GROUP_PATTERN, isValidPercent } from './ingest.js';
export const DEFAULT_SETTINGS = Object.freeze({ enabled: false, retentionMonths: 3 });
export const PROVIDERS = Object.freeze(['claude', 'codex']);
export const MAX_POINTS_PER_MONTH = 10000;
const WEEKLY_RESET_MAX_MIN = 7 * 24 * 60 + 60, SESSION_RESET_MAX_MIN = 6 * 60;
// Antigravity has a separate series per model group, so groups never blend.
const SERIES = `(?:claude|codex|antigravity~${GROUP_PATTERN})`;
const seriesKey = new RegExp(`^(${SERIES}):(\\d{4}-\\d{2})$`);
const seriesFor = (provider, usage) => provider === 'antigravity' ? `antigravity~${usage?.group}` : provider;
const SETTINGS = 'history:settings';
const GENERATION = 'history:generation';
const PREFIX = 'history:points:';
const minute = ms => Math.floor(ms / 60000);
const pct = v => isValidPercent(v) ? Math.round(v * 10) / 10 : null;
const reset = (v, observed, maxMinutes) => { const t = typeof v === 'string' ? Date.parse(v) : NaN; const r = Number.isFinite(t) ? minute(t) : null; return r !== null && r > observed && r <= observed + maxMinutes ? r : null; };
const cleanReset = (v, observed, maxMinutes) => v !== null && v > observed && v <= observed + maxMinutes ? v : null;
const month = ms => new Date(ms).toISOString().slice(0, 7);
const cutoff = (n, now) => { const d = new Date(now); return month(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n + 1, 1)); };
const generationPrefix = generation => generation === 'legacy' ? PREFIX : `${PREFIX}g-${generation}:`;
const keyFor = (generation, provider, ms) => `${generationPrefix(generation)}${provider}:${month(ms)}`;
const validPoint = p => Array.isArray(p) && p.length === 5 && Number.isSafeInteger(p[0]) && p[0] >= 0 && isValidPercent(p[1]) && (p[2] === null || isValidPercent(p[2])) && p.slice(3).every(v => v === null || (Number.isSafeInteger(v) && v >= 0));
const sameReset = (a, b) => a === null || b === null ? a === b : Math.abs(a - b) <= 5;

export function pointOf(usage) {
  if (!Number.isFinite(usage?.fetched_at) || usage.fetched_at < 0) return null;
  const weekly = pct(usage.weekly?.used_percent);
  if (weekly === null) return null;
  const observed = minute(usage.fetched_at);
  return [observed, weekly, pct(usage.session?.used_percent), reset(usage.weekly?.resets_at, observed, WEEKLY_RESET_MAX_MIN), reset(usage.session?.resets_at, observed, SESSION_RESET_MAX_MIN)];
}

async function activeGeneration(kv) {
  const generation = await kv.get(GENERATION);
  return typeof generation === 'string' && /^[a-zA-Z0-9-]+$/.test(generation) ? generation : 'legacy';
}
async function settingsState(kv) {
  const generation = await activeGeneration(kv);
  const stored = await kv.get(SETTINGS, 'json');
  if (!stored || typeof stored.enabled !== 'boolean' || !Number.isInteger(stored.retentionMonths) || stored.retentionMonths < 1 || stored.retentionMonths > 24) return { ...DEFAULT_SETTINGS, antigravity: false, generation };
  const collectionGeneration = typeof stored.generation === 'string' ? stored.generation : 'legacy';
  // Antigravity needs its own yes: settings saved before it existed don't cover it.
  return { enabled: stored.enabled && collectionGeneration === generation, retentionMonths: stored.retentionMonths, antigravity: stored.antigravity === true && collectionGeneration === generation, generation };
}
export async function getSettings(kv) {
  const { enabled, retentionMonths, antigravity } = await settingsState(kv);
  return { enabled, retentionMonths, antigravity };
}
export function validSettings(body) {
  return body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === ('antigravity' in body ? 3 : 2) && (!('antigravity' in body) || typeof body.antigravity === 'boolean') && typeof body.enabled === 'boolean' && Number.isInteger(body.retentionMonths) && body.retentionMonths >= 1 && body.retentionMonths <= 24;
}
export async function setSettings(kv, settings) {
  const previous = await settingsState(kv);
  const { generation } = previous;
  const antigravity = settings.antigravity ?? previous.antigravity;
  await kv.put(SETTINGS, JSON.stringify({ enabled: settings.enabled, retentionMonths: settings.retentionMonths, antigravity, generation }));
  await pruneHistory(kv, { ...settings, generation });
  return getSettings(kv);
}
async function allKeys(kv) {
  let cursor;
  const keys = [];
  do {
    const page = await kv.list({ prefix: PREFIX, ...(cursor ? { cursor } : {}) });
    keys.push(...page.keys.map(k => k.name));
    if (page.list_complete) break;
    if (!page.cursor || page.cursor === cursor) throw new Error('History listing failed');
    cursor = page.cursor;
  } while (true);
  return keys;
}
async function retainedKeys(kv, months, now, generation) {
  const first = cutoff(months, now), last = month(now);
  const keys = await allKeys(kv), keep = [];
  for (const key of keys) {
    const prefix = generationPrefix(generation);
    if (!key.startsWith(prefix)) continue;
    const match = seriesKey.exec(key.slice(prefix.length));
    if (!match) continue;
    if (match[2] >= first && match[2] <= last) keep.push(key);
    else await kv.delete(key);
  }
  return keep.sort();
}
function expiryFor(key, months) {
  const [year, m] = key.slice(-7).split('-').map(Number);
  return Math.floor(Date.UTC(year, m - 1 + months, 1) / 1000);
}
async function pointsFor(kv, key, now) {
  const ownerMonth = key.slice(-7);
  const value = await kv.get(key, 'json');
  return (Array.isArray(value) ? value : []).filter(p => validPoint(p) && p[0] <= minute(now) && month(p[0] * 60000) === ownerMonth).map(p => [p[0], p[1], p[2], cleanReset(p[3], p[0], WEEKLY_RESET_MAX_MIN), cleanReset(p[4], p[0], SESSION_RESET_MAX_MIN)]).slice(-MAX_POINTS_PER_MONTH);
}
export async function pruneHistory(kv, settings, now = Date.now()) {
  // A fresh installation must never touch history point keys.
  if (!settings) {
    if (!(await kv.get(SETTINGS))) return;
    settings = await settingsState(kv);
  }
  await retainedKeys(kv, settings.retentionMonths, now, settings.generation);
}
export async function readHistory(kv, now = Date.now()) {
  const state = await settingsState(kv);
  const { generation, ...settings } = state;
  const providers = { claude: [], codex: [] };
  // A fresh installation does not touch point storage at all.
  if (!settings.enabled && !(await kv.get(SETTINGS))) return { ...settings, providers };
  for (const key of await retainedKeys(kv, settings.retentionMonths, now, generation)) {
    const provider = key.slice(generationPrefix(generation).length).split(':')[0];
    (providers[provider] ||= []).push(...await pointsFor(kv, key, now));
  }
  for (const provider of Object.keys(providers)) providers[provider].sort((a, b) => a[0] - b[0]);
  return { ...settings, providers };
}
export async function recordHistory(kv, provider, usage, now = Date.now()) {
  const settings = await settingsState(kv);
  const series = seriesFor(provider, usage);
  if (!settings.enabled || (provider === 'antigravity' && !settings.antigravity) || !seriesKey.test(`${series}:0000-00`)) return;
  const point = pointOf(usage);
  if (!point || point[0] > minute(now) || month(usage.fetched_at) < cutoff(settings.retentionMonths, now)) return;
  const keys = (await retainedKeys(kv, settings.retentionMonths, now, settings.generation)).filter(k => k.startsWith(`${generationPrefix(settings.generation)}${series}:`));
  let last = null;
  for (const key of keys) {
    const points = await pointsFor(kv, key, now);
    for (const p of points) if (!last || p[0] > last[0]) last = p;
  }
  if (last && (point[0] <= last[0] || (point[1] === last[1] && point[2] === last[2] && sameReset(point[3], last[3]) && sameReset(point[4], last[4])))) return;
  const key = keyFor(settings.generation, series, usage.fetched_at);
  const points = await pointsFor(kv, key, now);
  points.push(point);
  const current = await settingsState(kv);
  if (!current.enabled || (provider === 'antigravity' && !current.antigravity) || current.generation !== settings.generation) return;
  await kv.put(key, JSON.stringify(points.slice(-MAX_POINTS_PER_MONTH)), { expiration: Math.max(expiryFor(key, settings.retentionMonths), Math.ceil(Date.now() / 1000) + 60) });
}
export async function deleteHistory(kv) {
  // Disable first so an interrupted deletion cannot continue collecting.
  const { generation: previousGeneration, ...settings } = await settingsState(kv);
  const generation = crypto.randomUUID();
  await kv.put(GENERATION, generation);
  await kv.put(SETTINGS, JSON.stringify({ ...settings, enabled: false, antigravity: false, generation }));
  for (const key of await allKeys(kv)) await kv.delete(key);
  return { ...settings, enabled: false, antigravity: false };
}
