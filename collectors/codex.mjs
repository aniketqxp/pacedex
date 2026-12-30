#!/usr/bin/env node
// Asks the official, already signed-in Codex CLI for its rate limits over the
// app-server protocol (account/rateLimits/read). Codex keeps its credentials;
// this starts no thread or turn, so it spends no model usage.
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { build, percent, isoTime, groupId, deliver } from "./lib.mjs";

const DURATIONS = { 300: "five_hour", 10080: "weekly" };

// Windows are identified by their stated duration, never by position. Credits,
// spend limits, plan and account fields are not read.
export function codexWindows(result) {
  const byId = result?.rateLimitsByLimitId;
  const buckets = byId && Object.keys(byId).length ? Object.entries(byId) : [[result?.rateLimits?.limitId || "codex", result?.rateLimits]];
  return buckets.flatMap(([id, snap]) => [snap?.primary, snap?.secondary].flatMap((w) => {
    const window = DURATIONS[w?.windowDurationMins], group = groupId(id);
    return window && group ? [{ group, window, usedPercent: percent(w.usedPercent), resetsAt: isoTime(w.resetsAt) }] : [];
  }));
}

export function readRateLimits(command = "codex", args = ["app-server"], timeoutMs = 20000) {
  return new Promise((done, fail) => {
    // Windows installs may be a .cmd shim, which needs a shell. Both values are fixed.
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], shell: process.platform === "win32" && command === "codex" });
    const send = (m) => child.stdin.write(JSON.stringify(m) + "\n");
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer); child.stdin.end(); child.kill();
      error ? fail(error) : done(value);
    };
    const timer = setTimeout(() => finish(new Error("Codex app-server timed out")), timeoutMs);
    child.on("error", () => finish(new Error("Couldn't start the Codex CLI")));
    child.on("close", () => finish(new Error("Codex app-server closed early")));
    child.stdin.on("error", () => {});
    createInterface({ input: child.stdout }).on("line", (line) => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      if (m.id === 1) {
        if (m.error) return finish(new Error("Codex refused to initialize"));
        send({ method: "initialized" });
        send({ id: 2, method: "account/rateLimits/read" });
      } else if (m.id === 2) finish(m.error ? new Error("Codex couldn't read rate limits; is the CLI signed in?") : null, m.result);
    });
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "pacedex_collector", title: "PaceDex collector", version: "1.0.0" } } });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await deliver(build("codex-app-server", codexWindows(await readRateLimits()))); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
