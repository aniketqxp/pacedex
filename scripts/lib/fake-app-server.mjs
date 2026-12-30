// Synthetic stand-in for `codex app-server`; no account, no network.
import { createInterface } from "node:readline";
const mode = process.argv[2], methods = [];
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  methods.push(m.method);
  const reply = (body) => console.log(JSON.stringify({ id: m.id, ...body }));
  if (mode === "silent") return;
  if (m.method === "initialize") reply({ result: {} });
  if (m.method === "account/rateLimits/read") reply(mode === "ok" ? { result: { methods } } : { error: { code: -32600, message: "not signed in" } });
});
