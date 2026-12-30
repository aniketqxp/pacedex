#!/usr/bin/env node
// Claude Code statusline command: https://code.claude.com/docs/en/statusline
// Reads the JSON Claude Code writes to stdin and forwards only the 5-hour and
// 7-day rate limits. It reads no credential and sends nothing to Anthropic.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build, percent, isoTime, deliver } from "./lib.mjs";

export function claudeWindows(input) {
  return [["five_hour", "five_hour"], ["seven_day", "weekly"]].flatMap(([field, window]) => {
    const w = input?.rate_limits?.[field];
    if (!w || typeof w !== "object") return [];
    return [{ group: "claude", window, usedPercent: percent(w.used_percentage), resetsAt: isoTime(w.resets_at) }];
  });
}

// The status line re-renders without new data. The observation time only moves
// when the limits or the session's API time do, so old numbers go stale.
export async function observedAt(input, windows, cache, now = Date.now()) {
  const mark = createHash("sha256").update(JSON.stringify([input?.session_id, input?.cost?.total_api_duration_ms, windows])).digest("hex");
  try {
    const last = JSON.parse(await readFile(cache, "utf8"));
    if (last.mark === mark && Number.isFinite(last.at) && last.at <= now) return { at: last.at, mark, repeat: last.sent === true };
  } catch {}
  await remember(cache, { mark, at: now });
  return { at: now, mark, repeat: false };
}
// Marked sent only after delivery, so a failed send is retried with its first time.
export const remember = (cache, { mark, at }, sent = false) => writeFile(cache, JSON.stringify({ mark, at, sent }));

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  let label = "PaceDex: no limits yet";
  try {
    const input = JSON.parse(text);
    const windows = claudeWindows(input);
    if (windows.length) {
      label = windows.map((w) => `${w.window === "weekly" ? "7d" : "5h"} ${w.usedPercent ?? "?"}%`).join(" · ");
      if (process.argv.includes("--dry-run")) await deliver(build("claude-statusline", windows));
      else {
        const cache = join(tmpdir(), "pacedex-claude-seen.json");
        const seen = await observedAt(input, windows, cache);
        // A repeat was already sent; skipping it keeps the status line quick.
        if (!seen.repeat) {
          await deliver(build("claude-statusline", windows, seen.at));
          await remember(cache, seen, true);
        }
      }
    }
  } catch { label = "PaceDex: not sent"; }
  console.log(label);
}
