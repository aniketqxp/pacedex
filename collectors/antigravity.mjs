#!/usr/bin/env node
// Antigravity CLI quota via `agy usage --json`
// (https://antigravity.google/docs/cli/commands/usage/). The CLI keeps its own
// sign-in; only group names, window kinds, fractions and reset times are read.
//   node collectors/antigravity.mjs [--input saved.json] [--dry-run]
// Output shape as observed from agy 1.6.6:
//   command.data.groups[] { name, buckets[] { window, remaining_fraction, reset_time } }
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { build, isoTime, groupId, deliver } from "./lib.mjs";

const WINDOWS = { "5h": "five_hour", weekly: "weekly" };

export function agyWindows(data) {
  const groups = data?.command?.data?.groups;
  if (!Array.isArray(groups)) throw new Error("No quota groups in the output; this Antigravity CLI version may not be supported");
  const seen = new Set();
  return groups.flatMap((g) => (Array.isArray(g?.buckets) ? g.buckets : []).flatMap((b) => {
    // Other window kinds are skipped rather than guessed at.
    const window = Object.hasOwn(WINDOWS, b?.window) ? WINDOWS[b.window] : null;
    const group = groupId(g.name);
    if (!window || !group) return [];
    if (seen.has(`${group}/${window}`)) throw new Error("Two quota rows share a group and window");
    seen.add(`${group}/${window}`);
    // A missing fraction is unknown, never "all used" or "unused".
    const left = b.remaining_fraction;
    const usedPercent = typeof left === "number" && left >= 0 && left <= 1 ? Math.round((1 - left) * 1000) / 10 : null;
    return [{ group, window, usedPercent, resetsAt: isoTime(b.reset_time) }];
  }));
}

// A CLI without the `usage` subcommand could read the word as a prompt and spend
// model quota, so check its help first.
export async function readUsage(command = "agy", prefix = []) {
  const run = async (args, timeout) => {
    const pending = promisify(execFile)(command, [...prefix, ...args], { timeout, maxBuffer: 1e6 });
    pending.child.stdin.end();
    return pending;
  };
  const help = await run(["--help"], 15000);
  if (!/^\s+usage\s/m.test(`${help.stdout}\n${help.stderr}`)) throw new Error("This Antigravity CLI has no usage command");
  return (await run(["usage", "--json"], 60000)).stdout;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const i = process.argv.indexOf("--input");
    const text = i < 0 ? await readUsage() : await readFile(process.argv[i + 1], "utf8");
    let data;
    try { data = JSON.parse(text); } catch { throw new Error("Antigravity output was not JSON"); }
    await deliver(build("antigravity-cli", agyWindows(data)));
  } catch (e) { console.error(e.code ? "Couldn't run or read Antigravity usage" : e.message); process.exitCode = 1; }
}
