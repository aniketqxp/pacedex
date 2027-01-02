// One command from a fresh copy to a working app: `npm run setup`.
// Safe to run again: keys already in .secrets.local are reused, never replaced,
// so a re-run redeploys without signing your phone or widget out.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import QRCode from "qrcode";

const FILE = ".secrets.local";
const WIN = process.platform === "win32";

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", shell: WIN, ...opts });
const wrangler = (args, opts) => run("npx", ["wrangler", ...args], opts);
const say = (s = "") => console.log(s);
const fail = (s) => { console.error(`\n✗ ${s}`); process.exit(1); };

if (Number(process.versions.node.split(".")[0]) < 20) fail("Node 20 or newer is needed.");

// ---- 1. Cloudflare sign-in ----
say("Checking your Cloudflare sign-in…");
// Wrangler exits 0 when you're signed out, so that is read from what it says.
// Any other failure stops here, before a key is made or anything is deployed.
function signedIn() {
  const r = wrangler(["whoami"]);
  const text = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  if (/not authenticated|not logged in/i.test(text)) return false;
  if (r.status !== 0) fail(`Couldn't check your Cloudflare sign-in:\n${text || r.error?.message || "Wrangler gave no reason."}`);
  return true;
}
if (!signedIn()) {
  say("A browser window will open to sign in to Cloudflare.");
  if (wrangler(["login"], { stdio: "inherit" }).status !== 0 || !signedIn()) fail("Cloudflare sign-in didn't finish.");
}

// ---- 2. Keys: reuse what's saved, make what's missing ----
function readSaved() {
  if (!existsSync(FILE)) return {};
  const text = readFileSync(FILE, "utf8").replace(/^\uFEFF/, "");
  return Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => {
        const eq = l.indexOf("=");
        return [l.slice(0, eq), l.slice(eq + 1).trim()];
      })
  );
}
function isValidVapidJwk(raw) {
  try {
    const jwk = JSON.parse(raw);
    return Boolean(
      jwk && typeof jwk === "object" && jwk.kty === "EC" && jwk.crv === "P-256" &&
      typeof jwk.x === "string" && jwk.x && typeof jwk.y === "string" && jwk.y &&
      typeof jwk.d === "string" && jwk.d
    );
  } catch {
    return false;
  }
}
function normalizeWorkerUrl(raw) {
  if (!raw || /\s/.test(raw)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || !u.hostname || u.pathname !== "/" || u.search || u.hash) return null;
    return u.origin;
  } catch {
    return null;
  }
}

const saved = readSaved();
if (saved.VAPID_PRIVATE_JWK && !isValidVapidJwk(saved.VAPID_PRIVATE_JWK)) {
  fail(`${FILE} has an invalid or truncated VAPID_PRIVATE_JWK. Remove that line to generate a new push key (and re-enable notifications), or delete ${FILE} to reset all keys.`);
}
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const keys = {
  APP_KEY: saved.APP_KEY || b64url(random(24)),
  WIDGET_KEY: saved.WIDGET_KEY || b64url(random(24)),
  INGEST_KEY: saved.INGEST_KEY || b64url(random(24)),
  VAPID_PRIVATE_JWK: saved.VAPID_PRIVATE_JWK || (await vapidKey()),
};

function redact(text) {
  let out = String(text ?? "");
  const sensitive = Object.values(keys).filter(Boolean);
  try {
    const d = JSON.parse(keys.VAPID_PRIVATE_JWK).d;
    if (d) sensitive.push(d);
  } catch { /* already validated */ }
  for (const val of sensitive) out = out.replaceAll(val, "[redacted]");
  return out;
}

async function vapidKey() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return JSON.stringify({ kty, crv, x, y, d });
}

// Written atomically before anything is deployed, so an interrupted write or later failure never loses a key.
function save(extra = {}) {
  const all = { ...saved, ...keys, ...extra };
  const content = [
    "# Pacedex keys. Never commit or share this file; it is in .gitignore.",
    "# Deleting it and running setup again makes new keys and signs every device out.",
    ...Object.entries(all).map(([k, v]) => `${k}=${v}`),
    "",
  ].join("\n");
  const tmp = `${FILE}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, content, { mode: 0o600 });
    renameSync(tmp, FILE);
  } catch (err) {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* best effort */ }
    fail(`Couldn't save ${FILE}: ${err.message}`);
  }
}
save();

// ---- 3. Deploy, and learn the Worker's address ----
say("\nDeploying the Worker (the first run also creates its storage)…");
// Wrangler only asks its first-run questions (such as registering a workers.dev
// subdomain) when stdout is your terminal, so its output is never captured here.
// The address comes from the report Wrangler writes to WRANGLER_OUTPUT_FILE_PATH.
const reportDir = mkdtempSync(join(tmpdir(), "pacedex-deploy-"));
process.on("exit", () => rmSync(reportDir, { recursive: true, force: true }));
const report = join(reportDir, "wrangler.ndjson");
await new Promise((resolve) => {
  const p = spawn("npx", ["wrangler", "deploy"], { shell: WIN, stdio: "inherit", env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: report } });
  p.on("error", (e) => fail(`Couldn't start the deploy: ${e.message}`));
  p.on("close", (code) => (code === 0 ? resolve() : fail("Deploy failed; the message above says why.")));
});

function deployEntry() {
  if (!existsSync(report)) return null;
  return readFileSync(report, "utf8").split("\n").reduce((found, line) => {
    try {
      const entry = JSON.parse(line);
      return entry.type === "deploy" ? entry : found;
    } catch {
      return found;
    }
  }, null);
}
const deployed = deployEntry();
// Declining one of Wrangler's questions can exit 0 with nothing deployed, and no targets.
if (deployed && !Array.isArray(deployed.targets)) fail("Wrangler stopped before deploying. Run setup again when you're ready.");
const reportedUrl = deployed?.targets.find((t) => /^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(t));
if (!reportedUrl && saved.WORKER_URL && !normalizeWorkerUrl(saved.WORKER_URL)) {
  fail(`${FILE} has an invalid WORKER_URL. Set WORKER_URL=https://… (no path or query) or remove that line, then run setup again.`);
}
const url = reportedUrl || normalizeWorkerUrl(saved.WORKER_URL);
if (!url) fail("Deployed, but couldn't find the workers.dev address in Wrangler's output. Add WORKER_URL=https://… to .secrets.local and run setup again.");
save({ WORKER_URL: url });

// ---- 4. Secrets on the Worker ----
// Through stdin, so no key ever appears in a command line or shell history.
say("\nSaving keys on the Worker…");
const secrets = { ...keys, VAPID_SUBJECT: url };
const bulk = wrangler(["secret", "bulk"], { input: JSON.stringify(secrets) });
if (bulk.status !== 0) {
  const detail = redact((bulk.stderr || bulk.stdout || bulk.error?.message || "Wrangler gave no reason.").trim());
  fail(`Couldn't save the secrets:\n${detail}`);
}

// ---- Done ----
const link = `${url}/#key=${keys.APP_KEY}`;
say(`\n✓ Pacedex is live at ${url}\n`);
say("Point your iPhone's camera at this code, open the link in Safari,");
say("then tap Share → Add to Home Screen:\n");
say(await QRCode.toString(link, { type: "terminal", small: true }));
say(`Or open the link directly:\n\n  ${link}\n`);
say("The link signs the app in; treat it like a password.");
if (saved.ENC_KEY || saved.RELAY_KEY) say("\nThis install had provider sign-ins. Nothing was deleted; see docs/MIGRATION.md.");
say("\nTo report usage from this computer, set up the collectors: see collectors/README.md.");
say("Setup changes no Claude, Codex or Antigravity configuration.");
