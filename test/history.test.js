import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { recordHistory, pointOf } from '../src/history.js';

class KV {
  map = new Map(); calls = []; failPoints = false;
  async get(k, type) { this.calls.push(['get', k]); if (this.failPoints && k.startsWith('history:points:')) throw Error('secret'); const v = this.map.get(k); return v === undefined ? null : type === 'json' ? JSON.parse(v) : v; }
  async put(k, v, options) { this.calls.push(['put', k, options]); if (this.failPoints && k.startsWith('history:points:')) throw Error('secret'); this.map.set(k, v); }
  async delete(k) { this.calls.push(['delete', k]); this.map.delete(k); }
  async list({ prefix, cursor }) { this.calls.push(['list', prefix]); const keys = [...this.map.keys()].filter(k => k.startsWith(prefix)).sort(); const start = Number(cursor || 0), page = keys.slice(start, start + 2); return { keys: page.map(name => ({ name })), list_complete: start + 2 >= keys.length, cursor: String(start + 2) }; }
}
const makeEnv = () => ({ USAGE: new KV(), APP_KEY: 'app', WIDGET_KEY: 'widget', INGEST_KEY: 'ingest', HISTORY_KEY: 'history', ENC_KEY: btoa(String.fromCharCode(...new Uint8Array(32))) });
const request = async (env, path, key = 'app', method = 'GET', body) => worker.fetch(new Request(`https://example.test${path}`, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
const data = async (...args) => (await request(...args)).json();
const settings = { enabled: true, retentionMonths: 3 };
let tick = 0;
const reading = () => ({ v: 1, source: 'codex-app-server', observedAt: new Date(Date.now() - 1000 + tick++).toISOString(), windows: [
  { group: 'codex', window: 'weekly', usedPercent: 25, resetsAt: null }, { group: 'codex', window: 'five_hour', usedPercent: 12, resetsAt: null }] });

test('authorization scopes and default off do not access point storage', async () => {
  const env = makeEnv();
  assert.deepEqual(await data(env, '/api/history'), { enabled: false, retentionMonths: 3, antigravity: false, providers: { claude: [], codex: [] } });
  assert.equal((await request(env, '/api/history', 'history')).status, 200);
  assert.equal((await request(env, '/api/history/export', 'history')).status, 200);
  for (const path of ['/api/history/settings', '/api/usage', '/api/ingest']) assert.equal((await request(env, path, 'history')).status, 401);
  assert.equal((await request(env, '/api/history', 'widget')).status, 401);
  assert.equal((await request(env, '/api/usage', 'widget')).status, 200);
  assert.equal((await request(env, '/api/history', 'ingest')).status, 401);
  assert.equal((await request(env, '/api/history', 'history', 'DELETE')).status, 401);
  await request(env, '/api/ingest', 'ingest', 'POST', reading());
  assert.equal(env.USAGE.calls.some(([op, k]) => k.startsWith('history:points:')), false);
});

test('strict settings, pushed collection, sanitized export, disabled preservation and delete', async () => {
  const env = makeEnv();
  for (const bad of [{ enabled: 1, retentionMonths: 3 }, { enabled: true, retentionMonths: 0 }, { enabled: true, retentionMonths: 25 }, { enabled: true, retentionMonths: 1.1 }, { enabled: true }, { ...settings, extra: 1 }]) assert.equal((await request(env, '/api/history/settings', 'app', 'POST', bad)).status, 400);
  assert.deepEqual(await data(env, '/api/history/settings', 'app', 'POST', settings), { ...settings, antigravity: false });
  await request(env, '/api/ingest', 'ingest', 'POST', reading());
  const exported = await data(env, '/api/history/export', 'history');
  assert.equal(exported.schemaVersion, 1); assert.ok(Number.isFinite(Date.parse(exported.exportedAt)));
  assert.deepEqual(exported.providers.codex[0].slice(1), [25, 12, null, null]);
  assert.doesNotMatch(JSON.stringify(exported), /PRIVATE|SECRET|account|token/);
  await request(env, '/api/history/settings', 'app', 'POST', { ...settings, enabled: false });
  assert.equal((await data(env, '/api/history')).providers.codex.length, 1);
  await request(env, '/api/history', 'app', 'DELETE');
  assert.deepEqual((await data(env, '/api/history')).providers.codex, []);
  assert.equal((await data(env, '/api/history/settings')).enabled, false);
});

test('retention, pagination, monotonicity, reset jitter and unknown session', async () => {
  const env = makeEnv(); await request(env, '/api/history/settings', 'app', 'POST', settings);
  const now = Date.now(), d = new Date(now);
  for (let i = 0; i < 7; i++) { const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); const m = dt.toISOString().slice(0, 7); env.USAGE.map.set(`history:points:claude:${m}`, JSON.stringify([[Math.floor(dt / 60000), i, null, null, null]])); }
  const result = await data(env, '/api/history');
  assert.equal(result.providers.claude.length, 3);
  assert.equal([...env.USAGE.map.keys()].filter(k => k.startsWith('history:points:')).length, 3);
  const kv = new KV(); await kv.put('history:settings', JSON.stringify(settings));
  const make = (t, value, reset) => ({ fetched_at: t, weekly: { used_percent: value, resets_at: new Date(reset).toISOString() } });
  assert.equal(pointOf(make(now, 0, now))[2], null);
  await recordHistory(kv, 'claude', make(now - 120000, 1, now), now);
  await recordHistory(kv, 'claude', make(now - 60000, 1, now + 4 * 60000), now);
  await recordHistory(kv, 'claude', make(now - 180000, 2, now), now);
  assert.equal(JSON.parse([...kv.map.entries()].find(([k]) => k.startsWith('history:points:'))[1]).length, 1);
  for (let i = 0; i < 7; i++) kv.map.set(`history:points:codex:200${i}-01`, '[]');
  const env2 = { ...env, USAGE: kv }; await request(env2, '/api/history', 'app', 'DELETE');
  assert.equal([...kv.map.keys()].filter(k => k.startsWith('history:points:')).length, 0);
});

test('history failure does not fail the ingested snapshot', async () => {
  const env = makeEnv(); await request(env, '/api/history/settings', 'app', 'POST', settings); env.USAGE.failPoints = true;
  assert.equal((await request(env, '/api/ingest', 'ingest', 'POST', reading())).status, 200);
  assert.equal((await data(env, '/api/usage')).codex.weekly.used_percent, 25);
});

test('legacy sign-ins survive cron, clear readings and ingest; old credential routes are gone', async () => {
  const env = makeEnv(), old = globalThis.fetch;
  const legacy = ['tokens:claude', 'tokens:codex', 'pending:claude', 'pending:codex', 'dispatch:codex'];
  for (const k of legacy) env.USAGE.map.set(k, 'legacy-synthetic');
  globalThis.fetch = async () => { throw Error('no network expected'); };
  try {
    let pending; await worker.scheduled({}, env, { waitUntil(p) { pending = p; } }); await pending;
    for (const provider of ['claude', 'codex']) assert.equal((await request(env, '/api/unlink', 'app', 'POST', { provider })).status, 200);
    assert.equal((await request(env, '/api/ingest', 'ingest', 'POST', reading())).status, 200);
    for (const path of ['/api/claude/start', '/api/claude/finish', '/api/codex/start', '/api/codex/poll', '/api/relay/codex-token', '/api/relay/codex-usage']) {
      assert.equal((await request(env, path, 'app', 'POST', {})).status, 404, path);
    }
  } finally { globalThis.fetch = old; }
  for (const k of legacy) assert.equal(env.USAGE.map.get(k), 'legacy-synthetic', k);
  assert.ok(!env.USAGE.calls.some(([op, k]) => op === 'delete' && legacy.includes(k)));
});

test('invalid percentages and wrong-month, future, malformed points never appear', async () => {
  const env = makeEnv(); await request(env, '/api/history/settings', 'app', 'POST', settings);
  const now = Date.now(), m = new Date(now).toISOString().slice(0, 7), t = Math.floor(now / 60000);
  for (const v of [-1, 101, NaN, '0', null]) assert.equal(pointOf({ fetched_at: now, weekly: { used_percent: v } }), null);
  assert.equal(pointOf({ fetched_at: now, weekly: { used_percent: 0 }, session: { used_percent: 101 } })[2], null);
  assert.equal(pointOf({ fetched_at: now, weekly: { used_percent: 1, resets_at: '9999-01-01T00:00:00Z' } })[3], null);
  const prev = Math.floor(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() - 1, 1) / 60000);
  env.USAGE.map.set(`history:points:claude:${m}`, JSON.stringify([[t, 1, null, null, null], [prev, 2, null, null, null], [t + 10, 3, null, null, null], [t, -1, null, null, null], [t, 101, null, null, null], [t, 1, null, null, null, 'secret']]));
  assert.deepEqual((await data(env, '/api/history')).providers.claude, [[t, 1, null, null, null]]);
});

test('monthly cap, expiration and retention reduction are enforced', async () => {
  const env = makeEnv(); await request(env, '/api/history/settings', 'app', 'POST', settings);
  const now = Date.now(), d = new Date(now), m = d.toISOString().slice(0, 7), old = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth()-2, 1)).toISOString().slice(0, 7), t = Math.floor(now/60000);
  env.USAGE.map.set(`history:points:codex:${m}`, JSON.stringify(Array.from({length: 10010}, () => [t-1, 1, null, null, null])));
  await recordHistory(env.USAGE, 'codex', { fetched_at: now, weekly: { used_percent: 2 } }, now);
  assert.equal(JSON.parse(env.USAGE.map.get(`history:points:codex:${m}`)).length, 10000);
  const write = env.USAGE.calls.filter(([op,k]) => op === 'put' && k === `history:points:codex:${m}`).at(-1);
  assert.equal(write[2].expiration, Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth()+3, 1)/1000));
  env.USAGE.map.set(`history:points:claude:${old}`, '[]');
  await request(env, '/api/history/settings', 'app', 'POST', { enabled: false, retentionMonths: 1 });
  assert.equal(env.USAGE.map.has(`history:points:claude:${old}`), false);
  assert.equal((await data(env, '/api/history/settings')).retentionMonths, 1);
});

test('scheduled maintenance prunes disabled history; fresh poll does not backfill', async () => {
  const env = makeEnv(), now = new Date(), old = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()-3, 1)).toISOString().slice(0,7);
  await request(env, '/api/ingest', 'ingest', 'POST', reading());
  await request(env, '/api/history/settings', 'app', 'POST', settings);
  assert.equal((await data(env, '/api/history')).providers.codex.length, 0);
  await request(env, '/api/ingest', 'ingest', 'POST', reading());
  assert.equal((await data(env, '/api/history')).providers.codex.length, 1);
  await request(env, '/api/history/settings', 'app', 'POST', {enabled: false, retentionMonths: 3});
  env.USAGE.map.set(`history:points:claude:${old}`, '[]');
  let pending; await worker.scheduled({}, env, { waitUntil(p) { pending = p; } }); await pending;
  assert.equal(env.USAGE.map.has(`history:points:claude:${old}`), false);
});

test('history and widget keys cannot manage history or notification preferences', async () => {
  const env = makeEnv();
  for (const key of ['widget', 'history']) {
    for (const [path, method, body] of [['/api/history/settings', 'POST', settings], ['/api/history', 'DELETE'], ['/api/notify/prefs', 'POST', {}]]) assert.equal((await request(env, path, key, method, body)).status, 401);
  }
  for (const path of ['/api/history', '/api/history/export', '/api/history/settings']) assert.equal((await request(env, path, 'widget')).status, 401);
});


test('an in-flight writer cannot resurrect a deleted history generation', async () => {
  const env = makeEnv(); await request(env, '/api/history/settings', 'app', 'POST', settings);
  const kv = env.USAGE, originalGet = kv.get.bind(kv); let release, entered;
  const blocked = new Promise(resolve => { release = resolve; });
  const reached = new Promise(resolve => { entered = resolve; });
  let once = true;
  kv.get = async (key, type) => {
    const value = await originalGet(key, type);
    if (once && key.startsWith('history:points:')) { once = false; entered(); await blocked; }
    return value;
  };
  const writing = recordHistory(kv, 'claude', { fetched_at: Date.now(), weekly: { used_percent: 25 } });
  await reached;
  await request(env, '/api/history', 'app', 'DELETE');
  await request(env, '/api/history/settings', 'app', 'POST', settings);
  release(); await writing;
  assert.deepEqual((await data(env, '/api/history')).providers.claude, []);
  assert.deepEqual((await data(env, '/api/history/export')).providers.claude, []);
});


test('delayed settings save cannot roll back a deletion marker', async () => {
  const env = makeEnv(); await request(env, '/api/history/settings', 'app', 'POST', settings);
  await request(env, '/api/ingest', 'ingest', 'POST', reading());
  const kv = env.USAGE, originalPut = kv.put.bind(kv); let release, entered;
  const blocked = new Promise(resolve => { release = resolve; });
  const reached = new Promise(resolve => { entered = resolve; });
  let once = true;
  kv.put = async (key, value, options) => {
    if (once && key === 'history:settings' && JSON.parse(value).enabled) { once = false; entered(); await blocked; }
    return originalPut(key, value, options);
  };
  const saving = request(env, '/api/history/settings', 'app', 'POST', settings);
  await reached;
  await request(env, '/api/history', 'app', 'DELETE');
  release();
  assert.equal((await (await saving).json()).enabled, false);
  assert.equal((await data(env, '/api/history/settings')).enabled, false);
  assert.deepEqual((await data(env, '/api/history/export')).providers.codex, []);
  await request(env, '/api/ingest', 'ingest', 'POST', reading());
  assert.deepEqual((await data(env, '/api/history')).providers.codex, []);
});
