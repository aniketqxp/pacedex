#!/usr/bin/env node
// Owner-run check that real collectors can deliver to PaceDex, without a
// deployment: an in-memory Worker on a random loopback port with one-off keys.
//   node scripts/verify-live.mjs codex antigravity
// Each named collector runs once, using your signed-in CLI. Only pass/fail and
// the shape of the readings are printed: no values, group names or raw output.
import http from "node:http";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import worker from "../src/worker.js";
import { MemoryKV } from "./lib/fixtures.mjs";

const COLLECTORS = { codex: "codex.mjs", antigravity: "antigravity.mjs" };

// An empty working directory, so no project settings are picked up. The
// collector's output is discarded; its exit code is enough.
async function runCollector(id, env) {
  const cwd = await mkdtemp(join(tmpdir(), "pacedex-verify-"));
  const file = fileURLToPath(new URL(`../collectors/${COLLECTORS[id]}`, import.meta.url));
  try {
    return await new Promise((done) => execFile(process.execPath, [file], { cwd, env, timeout: 100000 }, (error) => done(!error)));
  } finally { await rm(cwd, { recursive: true, force: true }).catch(() => {}); }
}

export async function verify(ids, run = runCollector) {
  const kv = new MemoryKV();
  const env = { USAGE: kv, APP_KEY: randomBytes(24).toString("base64url"), INGEST_KEY: randomBytes(24).toString("base64url") };
  const server = http.createServer(async (req, res) => {
    const chunks = []; let size = 0;
    for await (const chunk of req) { if ((size += chunk.length) <= 8192) chunks.push(chunk); }
    const response = await worker.fetch(new Request(new URL(req.url, "http://127.0.0.1"), { method: req.method, headers: req.headers,
      ...(req.method === "POST" ? { body: Buffer.concat(chunks) } : {}) }), env);
    res.writeHead(response.status); res.end(await response.text());
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}`, lines = [];
  try {
    for (const id of ids) {
      // These override any real Worker address in .secrets.local.
      const ran = await run(id, { ...process.env, PACEDEX_URL: url, PACEDEX_INGEST_KEY: env.INGEST_KEY });
      const record = await kv.get(`usage:${id}`, "json");
      const windows = (record?.groups || []).flatMap((g) => [g.session, g.weekly].filter(Boolean));
      const pass = ran && windows.some((w) => w.used_percent !== null);
      lines.push(`${id}: ${pass ? "PASS" : "FAIL"}${record ? "" : " (nothing delivered)"}`);
      (record?.groups || []).forEach((g, i) => lines.push(`  group ${i + 1}: ` + [["5h", g.session], ["weekly", g.weekly]].filter(([, w]) => w)
        .map(([name, w]) => `${name} usage=${w.used_percent === null ? "unknown" : "number"} reset=${w.resets_at === null ? "unknown" : Date.parse(w.resets_at) > Date.now() ? "future" : "past"}`).join(", ")));
    }
  } finally {
    server.closeAllConnections(); server.close(); kv.values.clear();
  }
  return lines;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const ids = [...new Set(process.argv.slice(2))];
  if (!ids.length || !ids.every((id) => Object.hasOwn(COLLECTORS, id))) {
    console.error("Usage: node scripts/verify-live.mjs codex antigravity"); process.exitCode = 1;
  } else {
    const lines = await verify(ids);
    console.log(lines.join("\n"));
    if (lines.some((l) => l.includes(": FAIL"))) process.exitCode = 1;
  }
}
