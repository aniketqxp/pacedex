# Collectors

Collectors run on your computer and send quota readings to your own Pacedex Worker. Your provider sign-ins stay in the official clients. Pacedex never asks for them, reads them or stores them.

## What is sent

```json
{ "v": 1, "source": "codex-app-server", "observedAt": "2030-01-01T00:00:00.000Z",
  "windows": [{ "group": "codex", "window": "weekly", "usedPercent": 25, "resetsAt": null }] }
```

That is the whole payload (invented values). `window` is `five_hour` or `weekly`; an unknown percentage or reset is `null`, and a missing window is left out. The Worker rejects any extra field, readings more than a day old, and readings no newer than the one it has. Add `--dry-run` to any collector to print the payload without sending it.

## Where to send it

Collectors read `WORKER_URL` and `INGEST_KEY` from `.secrets.local` (made by `npm run setup`). On another computer, set `PACEDEX_URL` and `PACEDEX_INGEST_KEY` instead. The ingest key can only submit readings.

Nothing here installs or schedules anything, or edits a provider's configuration. You choose what to turn on.

## Check before using it for real

With Codex and Antigravity signed in, this proves both can deliver, without a deployment:

```sh
node scripts/verify-live.mjs codex antigravity
```

It runs each collector once against an in-memory Worker on your own computer and prints only pass or fail and the kinds of windows found.

## Claude Code

Source: the [statusline JSON](https://code.claude.com/docs/en/statusline). Add this to your Claude Code settings yourself. It replaces any status line you already have.

```json
{ "statusLine": { "type": "command", "command": "node /path/to/pacedex/collectors/claude-statusline.mjs" } }
```

- `rate_limits` appears only for eligible plans, and only after the first response in a session. Readings update as you use Claude Code; they can't refresh while it's idle.
- Only the 5-hour and 7-day windows are sent. Spend limits are ignored.

## Codex

Source: `account/rateLimits/read` on the official CLI's [app-server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md). Sign in with the Codex CLI as usual, then run this whenever you want a reading, or schedule it with your operating system:

```sh
node collectors/codex.mjs
```

It starts no thread or turn. Windows are matched by their stated length (300 or 10080 minutes); others are dropped. Credits and spend limits are not read.

## Antigravity

Source: [`agy usage --json`](https://antigravity.google/docs/cli/commands/usage/). Sign in with the Antigravity CLI as usual, then run this by hand or on a schedule you choose:

```sh
node collectors/antigravity.mjs --dry-run   # look first
node collectors/antigravity.mjs
```

- The field mapping follows the output of `agy` 1.6.6. Another version may differ; if the quota groups aren't where expected, nothing is sent.
- The collector checks that `agy --help` lists `usage` before running it, so an older CLI can't mistake it for a prompt.
- Only `5h` and `weekly` windows are read. A missing fraction stays unknown.
- Each model group is kept separate. The ring shows one named group (the one with the most weekly use) and the app lists them all.
- `--input saved.json` reads saved output in place of running `agy`.
