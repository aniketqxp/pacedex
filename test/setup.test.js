// Runs scripts/setup.mjs in a throwaway folder against a fake `npx wrangler`.
// PATH holds only the fake and HOME is empty, so no real Wrangler, Cloudflare
// account or saved credential is reachable. Keys are the ones setup generates.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WIN = process.platform === "win32";
const SETUP = fileURLToPath(new URL("../scripts/setup.mjs", import.meta.url));
const MODULES = dirname(dirname(createRequire(import.meta.url).resolve("qrcode/package.json")));
const URL_ = "https://pacedex.example-test.workers.dev";

// Each reply is [exitCode, stdout, stderr, deploy report entry].
const OK = {
  whoami: [[0, "You are logged in (fake)."]],
  login: [[0, "Successfully logged in (fake)."]],
  deploy: [[0, "Uploaded pacedex", "", { targets: [URL_, "schedule: */10 * * * *"] }]],
  "secret bulk": [[0, "Finished processing secrets file"]],
};
const SIGNED_OUT = [0, "You are not authenticated. Please run `wrangler login`."];

const FAKE = `
import { appendFileSync, fstatSync, readFileSync } from "node:fs";
const args = process.argv.slice(2).slice(1);
const name = args.join(" ");
const stdin = name === "secret bulk" ? readFileSync(0, "utf8") : "";
const calls = readFileSync(process.env.FAKE_LOG, "utf8").split("\\n").filter(Boolean).map(JSON.parse);
const replies = JSON.parse(process.env.FAKE_REPLIES)[name] || [[97, "", "unexpected command"]];
let [code, out, err, entry] = replies[Math.min(calls.filter((c) => c.name === name).length, replies.length - 1)];
// Optional echo mode simulates Wrangler printing the secrets payload on error.
if (name === "secret bulk" && process.env.FAKE_ECHO_STDIN_ON_ERROR && code !== 0) err = "fake: bad payload " + stdin;
// The test gives setup a file as its stdout, standing in for your terminal. Like
// Wrangler with a pipe there, the fake can't ask to register a subdomain.
const direct = fstatSync(1).isFile();
if (name === "deploy" && process.env.FAKE_NEW_ACCOUNT && !direct) [code, out, err, entry] = [1, "", "fake: registration declined (non-interactive)"];
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ name, stdin, direct }) + "\\n");
const report = process.env.WRANGLER_OUTPUT_FILE_PATH;
if (entry && report) appendFileSync(report, [{ type: "wrangler-session" }, { type: "deploy", version: 1, ...entry }].map((e) => JSON.stringify(e) + "\\n").join(""));
if (out) console.log(out);
if (err) console.error(err);
process.exitCode = code;
`;

// Makes the OS fail to start the deploy process, so Node emits a real `error` event.
const BREAK_DEPLOY = `
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const spawn = cp.spawn;
cp.spawn = (cmd, args, opts) => spawn("pacedex-no-such-program", args, { ...opts, shell: false });
syncBuiltinESMExports();
`;

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), "pacedex-setup-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  copyFileSync(SETUP, join(dir, "setup.mjs"));
  symlinkSync(MODULES, join(dir, "node_modules"), "junction");
  writeFileSync(join(dir, "fake.mjs"), FAKE);
  writeFileSync(join(dir, "break-deploy.mjs"), BREAK_DEPLOY);
  writeFileSync(join(bin, "npx.cmd"), `@"${process.execPath}" "${join(dir, "fake.mjs")}" %*\r\n`);
  writeFileSync(join(bin, "npx"), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, "fake.mjs")}" "$@"\n`);
  chmodSync(join(bin, "npx"), 0o755);
  t.after(() => {
    unlinkSync(join(dir, "node_modules")); // the link only, never what it points to
    rmSync(dir, { recursive: true, force: true });
  });

  const log = join(dir, "calls.jsonl");
  const secrets = join(dir, ".secrets.local");
  return {
    secrets,
    read: () => readFileSync(secrets, "utf8"),
    leftovers: () => readdirSync(dir).filter((f) => f.startsWith("pacedex-deploy-") || f.endsWith(".tmp")),
    run(replies = {}, { breakDeploy = false, newAccount = false, echoSecretsOnError = false } = {}) {
      writeFileSync(log, "");
      const sys = process.env.SystemRoot;
      const screen = join(dir, "screen.txt");
      const fd = openSync(screen, "w");
      const r = spawnSync(process.execPath, [...(breakDeploy ? ["--import", pathToFileURL(join(dir, "break-deploy.mjs")).href] : []), "setup.mjs"], {
        cwd: dir,
        encoding: "utf8",
        stdio: ["pipe", fd, "pipe"],
        timeout: 30_000,
        env: {
          PATH: [bin, ...(WIN ? [join(sys, "System32")] : [])].join(delimiter),
          ...(WIN && { SystemRoot: sys, ComSpec: process.env.ComSpec, PATHEXT: ".COM;.EXE;.BAT;.CMD" }),
          HOME: dir,
          USERPROFILE: dir,
          TEMP: dir,
          TMP: dir,
          TMPDIR: dir,
          ...(newAccount && { FAKE_NEW_ACCOUNT: "1" }),
          ...(echoSecretsOnError && { FAKE_ECHO_STDIN_ON_ERROR: "1" }),
          FAKE_LOG: log,
          FAKE_REPLIES: JSON.stringify({ ...OK, ...replies }),
        },
      });
      closeSync(fd);
      const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map(JSON.parse);
      return { code: r.status, out: readFileSync(screen, "utf8") + r.stderr, calls, names: calls.map((c) => c.name) };
    },
  };
}

const values = (text) => Object.fromEntries(text.split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const KEYS = ["APP_KEY", "WIDGET_KEY", "INGEST_KEY", "VAPID_PRIVATE_JWK"];

// A failed run must exit 1, say why in plain words, and never look successful.
function assertStopped(r, message) {
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, message);
  assert.doesNotMatch(r.out, /is live at|#key=/);
  assert.doesNotMatch(r.out, /node:internal|triggerUncaughtException|Unhandled 'error'/);
}

test("first run succeeds, and a second run reuses every key", (t) => {
  const box = sandbox(t);
  const first = box.run();
  assert.equal(first.code, 0, first.out);
  assert.deepEqual(first.names, ["whoami", "deploy", "secret bulk"]);
  const saved = values(box.read());
  for (const k of KEYS) assert.ok(saved[k], k);
  assert.equal(saved.WORKER_URL, URL_);
  assert.ok(first.out.includes(`${URL_}/#key=${saved.APP_KEY}`));
  const uploaded = JSON.parse(first.calls.at(-1).stdin);
  for (const k of KEYS) assert.equal(uploaded[k], saved[k], k);

  const second = box.run();
  assert.equal(second.code, 0, second.out);
  assert.deepEqual(values(box.read()), saved);
  assert.deepEqual(JSON.parse(second.calls.at(-1).stdin), uploaded);
});

test("signed out: signs in, confirms it, then carries on", (t) => {
  const r = sandbox(t).run({ whoami: [SIGNED_OUT, OK.whoami[0]] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.names, ["whoami", "login", "whoami", "deploy", "secret bulk"]);
});

test("an unexpected whoami failure stops before keys or deploy", (t) => {
  const box = sandbox(t);
  const r = box.run({ whoami: [[1, "", "fake: API request failed"]] });
  assertStopped(r, /Couldn't check your Cloudflare sign-in[\s\S]*fake: API request failed/);
  assert.deepEqual(r.names, ["whoami"]);
  assert.equal(existsSync(box.secrets), false);
});

test("a failed login stops before deploy", (t) => {
  const r = sandbox(t).run({ whoami: [SIGNED_OUT], login: [[1, "", "fake: consent denied"]] });
  assertStopped(r, /sign-in didn't finish/);
  assert.deepEqual(r.names, ["whoami", "login"]);
});

test("a login that exits cleanly but leaves you signed out stops before deploy", (t) => {
  const r = sandbox(t).run({ whoami: [SIGNED_OUT] });
  assertStopped(r, /sign-in didn't finish/);
  assert.deepEqual(r.names, ["whoami", "login", "whoami"]);
});

for (const [title, replies, opts, message, calls] of [
  ["a deploy that exits with an error", { deploy: [[1, "", "fake: deploy rejected"]] }, {}, /Deploy failed/, ["whoami", "deploy"]],
  ["a deploy process that can't start", {}, { breakDeploy: true }, /Couldn't start the deploy[\s\S]*ENOENT/, ["whoami"]],
  ["a failed secret upload", { "secret bulk": [[1, "", "fake: secrets rejected"]] }, {}, /Couldn't save the secrets[\s\S]*fake: secrets rejected/, ["whoami", "deploy", "secret bulk"]],
]) {
  test(`${title} stops, and the retry reuses the same keys`, (t) => {
    const box = sandbox(t);
    const failed = box.run(replies, opts);
    assertStopped(failed, message);
    assert.deepEqual(failed.names, calls);
    const saved = values(box.read());
    for (const k of KEYS) assert.ok(!failed.out.includes(saved[k]), `${k} was printed`);

    const retry = box.run();
    assert.equal(retry.code, 0, retry.out);
    for (const k of KEYS) assert.equal(values(box.read())[k], saved[k], k);
  });
}

test("deploy writes straight to your terminal, so a new account can be asked to register", (t) => {
  const box = sandbox(t);
  const r = box.run({}, { newAccount: true });
  assert.equal(r.code, 0, r.out);
  assert.equal(r.calls.find((c) => c.name === "deploy").direct, true);
  assert.equal(values(box.read()).WORKER_URL, URL_);
  assert.deepEqual(box.leftovers(), []);
});

for (const [title, entry, message] of [
  ["no deploy report", undefined, /couldn't find the workers\.dev address/],
  ["a report with no workers.dev target", { targets: ["example.test/*", "schedule: */10 * * * *"] }, /couldn't find the workers\.dev address/],
  ["a deploy you declined", {}, /Wrangler stopped before deploying/],
]) {
  test(`${title} stops before secrets, and the retry reuses the same keys`, (t) => {
    const box = sandbox(t);
    const failed = box.run({ deploy: [[0, `See ${URL_}`, "", entry]] });
    assertStopped(failed, message);
    assert.deepEqual(failed.names, ["whoami", "deploy"]);
    assert.deepEqual(box.leftovers(), []);
    const saved = values(box.read());
    assert.equal(saved.WORKER_URL, undefined);

    const retry = box.run();
    assert.equal(retry.code, 0, retry.out);
    for (const k of KEYS) assert.equal(values(box.read())[k], saved[k], k);
  });
}

test("a saved address covers a later deploy that reports none, but not a declined one", (t) => {
  const box = sandbox(t);
  assert.equal(box.run().code, 0);
  const quiet = box.run({ deploy: [[0, ""]] });
  assert.equal(quiet.code, 0, quiet.out);
  assertStopped(box.run({ deploy: [[0, "", "", {}]] }), /Wrangler stopped before deploying/);
});

test("secret bulk failure redacts echoed keys and private JWK fields", (t) => {
  const box = sandbox(t);
  const failed = box.run({ "secret bulk": [[1, "", ""]] }, { echoSecretsOnError: true });
  assertStopped(failed, /Couldn't save the secrets[\s\S]*\[redacted\]/);
  const saved = values(box.read());
  for (const k of KEYS) assert.ok(!failed.out.includes(saved[k]), `${k} was leaked`);
  assert.ok(!failed.out.includes(JSON.parse(saved.VAPID_PRIVATE_JWK).d), "VAPID private exponent d was leaked");
  assert.deepEqual(box.leftovers(), []);
});

test("secret bulk failure with empty output reports a plain error", (t) => {
  const box = sandbox(t);
  const failed = box.run({ "secret bulk": [[1, "", ""]] });
  assertStopped(failed, /Couldn't save the secrets[\s\S]*Wrangler gave no reason/);
  assert.deepEqual(box.leftovers(), []);
});

test("truncated or invalid VAPID_PRIVATE_JWK in .secrets.local stops before deploy without leaking", (t) => {
  const box = sandbox(t);
  const broken = '{"kty":"EC","crv":"P-256","d":"fake-private-fragment';
  writeFileSync(box.secrets, `APP_KEY=existing-app-key\nVAPID_PRIVATE_JWK=${broken}\n`);
  const r = box.run();
  assertStopped(r, /invalid or truncated VAPID_PRIVATE_JWK/);
  assert.ok(!r.out.includes("fake-private-fragment"), "corrupt JWK fragment was printed");
  assert.deepEqual(r.names, ["whoami"]);
  assert.equal(values(box.read()).APP_KEY, "existing-app-key");
  assert.equal(values(box.read()).VAPID_PRIVATE_JWK, broken);
});

test("UTF-8 BOM and whitespace-only values in .secrets.local are handled safely", (t) => {
  const box = sandbox(t);
  writeFileSync(box.secrets, "\uFEFFAPP_KEY=keep-me-after-bom\r\nWIDGET_KEY=   \r\n");
  const r = box.run();
  assert.equal(r.code, 0, r.out);
  const saved = values(box.read());
  assert.equal(saved.APP_KEY, "keep-me-after-bom");
  assert.ok(saved.WIDGET_KEY && saved.WIDGET_KEY.trim().length > 0);
  assert.deepEqual(box.leftovers(), []);
});

test("malformed saved WORKER_URL is rejected when deploy reports no address", (t) => {
  const box = sandbox(t);
  writeFileSync(box.secrets, "APP_KEY=keep-me\nWORKER_URL=http://insecure.example.test\n");
  const failed = box.run({ deploy: [[0, ""]] });
  assertStopped(failed, /invalid WORKER_URL/);
  assert.deepEqual(failed.names, ["whoami", "deploy"]);
  assert.equal(values(box.read()).APP_KEY, "keep-me");
  assert.deepEqual(box.leftovers(), []);
});
