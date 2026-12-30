// Synthetic fixtures for local development; no provider credentials are used.
export class MemoryKV {
  constructor() { this.values = new Map(); }
  async get(key, type) {
    const entry = this.values.get(key);
    if (!entry) return null;
    if (entry.expiration && entry.expiration <= Date.now() / 1000) { this.values.delete(key); return null; }
    return type === 'json' || type?.type === 'json' ? JSON.parse(entry.value) : entry.value;
  }
  async put(key, value, options = {}) {
    this.values.set(key, { value: String(value), expiration: options.expiration ?? (options.expirationTtl ? Date.now() / 1000 + options.expirationTtl : null) });
  }
  async delete(key) { this.values.delete(key); }
  async list({ prefix = '', cursor, limit = 1000 } = {}) {
    const keys = [];
    for (const key of this.values.keys()) if (key.startsWith(prefix) && await this.get(key) !== null) keys.push(key);
    keys.sort();
    // Cursor is the last key, so deletion between pages does not skip entries.
    const page = keys.filter(key => !cursor || key > cursor).slice(0, limit);
    const list_complete = !page.length || keys.every(key => key <= page.at(-1));
    return { keys: page.map(name => ({ name })), list_complete, ...(list_complete ? {} : { cursor: page.at(-1) }) };
  }
}

export async function createDemoEnv(assets) {
  const USAGE = new MemoryKV(), now = Date.now(), min = 60000;
  const window = (used_percent, ms) => ({ used_percent, resets_at: new Date(now + ms).toISOString() });
  for (const [provider, weekly, session, weeklyDays, sessionHours] of [['claude', 62, 34, 3, 2], ['codex', 34, 12, 5, 3]]) {
    const source = provider === 'claude' ? 'claude-statusline' : 'codex-app-server';
    await USAGE.put(`usage:${provider}`, JSON.stringify({ source, fetched_at: now, groups: [{ id: provider, weekly: window(weekly, weeklyDays * 86400000), session: window(session, sessionHours * 3600000) }] }));
    const buckets = new Map();
    for (let day = 13; day >= 0; day--) for (const hours of [3, 1]) {
      const time = now - day * 86400000 - hours * 3600000;
      const target = now + weeklyDays * 86400000;
      const reset = target - Math.floor((target - time) / (7 * 86400000)) * 7 * 86400000;
      const elapsedDays = (time - (reset - 7 * 86400000)) / 86400000;
      const point = [Math.floor(time / min), Math.round(Math.min(95, 5 + elapsedDays * (provider === 'claude' ? 9 : 6)) * 10) / 10, null, Math.floor(reset / min), null];
      const month = new Date(time).toISOString().slice(0, 7), key = `history:points:${provider}:${month}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(point);
    }
    for (const [key, points] of buckets) await USAGE.put(key, JSON.stringify(points));
  }
  await USAGE.put('usage:antigravity', JSON.stringify({ source: 'antigravity-cli', fetched_at: now, groups: [
    { id: 'demo-alpha-models', weekly: window(47, 4 * 86400000), session: window(21, 2 * 3600000) },
    { id: 'demo-beta-models', weekly: window(18, 6 * 86400000), session: window(null, 3600000) },
  ] }));
  await USAGE.put('history:settings', JSON.stringify({ enabled: false, retentionMonths: 3 }));
  return { USAGE, ASSETS: assets, APP_KEY: 'local-demo', WIDGET_KEY: 'local-widget', HISTORY_KEY: 'local-history', INGEST_KEY: 'local-ingest' };
}
