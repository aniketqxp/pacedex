# Security

Each copy of Pacedex runs on its owner's own Cloudflare account. There's no shared server, so a problem in one copy can't reach another. The code itself can still have bugs, though, and those affect everyone who runs it.

## The keys

`npm run setup` makes these keys and keeps them in `.secrets.local`, which is gitignored. It also saves each one as a Worker secret.

| Key | Held by | What it can do |
| --- | --- | --- |
| `APP_KEY` | the Home Screen app | read usage, clear readings, manage notifications and history |
| `WIDGET_KEY` | the Scriptable widget, in the iOS Keychain | `GET /api/usage` only |
| `INGEST_KEY` | your computer's collectors | `POST /api/ingest` only |
| `HISTORY_KEY` (optional) | whatever you give it to | read and export history only |
| `VAPID_PRIVATE_JWK` | the Worker (and `.secrets.local`) | signs Web Push messages to your phone |

No provider credential is sent to or stored by Pacedex. Someone holding the ingest key could submit false readings, but could not read anything.

Requests without a valid key get a 401. Keys are compared in constant time.

## If a key leaks

Delete `.secrets.local` and run `npm run setup` again. That makes all-new keys, saves them on the Worker, and prints a new sign-in link for your phone. The old keys stop working. After that:

- Open the new link and add the app to your Home Screen again.
- Reconnect the widget from settings.
- Turn notifications on again.
- Give collectors on other computers the new ingest key.

## Reporting a problem

Please report vulnerabilities privately, through **Security → Report a vulnerability** on this repository, rather than in a public issue. Include what you found and how to reproduce it. I'll reply as soon as I can.
