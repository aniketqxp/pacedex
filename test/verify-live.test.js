import test from "node:test";
import assert from "node:assert/strict";
import { verify } from "../scripts/verify-live.mjs";
import { build, push } from "../collectors/lib.mjs";

// Fake collectors with invented readings; no CLI is started.
test("live check reports only shape, overrides the target and closes its server", async () => {
  let target;
  const lines = await verify(["codex", "antigravity"], async (id, env) => {
    target = env.PACEDEX_URL;
    if (id !== "codex") return false;
    await push(build("codex-app-server", [{ group: "secret-group", window: "weekly", usedPercent: 37.5, resetsAt: new Date(Date.now() + 3600000).toISOString() }]),
      { url: env.PACEDEX_URL, key: env.PACEDEX_INGEST_KEY });
    return true;
  });
  assert.deepEqual(lines, ["codex: PASS", "  group 1: weekly usage=number reset=future", "antigravity: FAIL (nothing delivered)"]);
  assert.match(target, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.doesNotMatch(lines.join(), /37|secret/);
  await assert.rejects(fetch(target));
});
