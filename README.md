<p align="center"><img src="docs/banner.png" alt="Pacedex" width="100%"></p>

Pacedex shows how much of your weekly **Claude Code**, **Codex** and **Antigravity** allowance you've used, and how far through the week you are, on your iPhone's Home Screen. It's a web app, a Scriptable widget and optional notifications, all served by a small Cloudflare Worker that you deploy to your own account.

**Live preview:** [pacedex.aniketshinde.dev](https://pacedex.aniketshinde.dev) shows the static v2 product page with invented sample data (no account or setup required; current production alias serves `dpl_2NsdjzrqWXvaT9vN1y4y1QSLwUSa`, promoted after the earlier snapshot in [`docs/parity-v2/PUBLISH-EVIDENCE.md`](docs/parity-v2/PUBLISH-EVIDENCE.md)). To run the real app locally with invented readings, use `npm run dev` below; to use your own quotas, follow **Set it up** to deploy your own Worker.

Nobody else runs it for you. Your provider sign-ins stay in their official clients on your computer. Small [collectors](collectors/README.md) there send quota readings, and nothing else about your account, to your Worker.

<p align="center">
  <img src="docs/screenshots/mobile.png" alt="Three rings from synthetic data: Claude Code, Codex and Antigravity with two sample model groups" width="300">
</p>

> [!IMPORTANT]
> This is an unofficial tool. It isn't made, endorsed or supported by Anthropic, OpenAI or Google. It reads quota from interfaces in their own command-line tools, which can change. The Antigravity mapping follows CLI version 1.6.6.

## Reading the ring

Each ring is one service's week, starting from that service's own reset at 12 o'clock.

- **Seven segments, one per day.** The days that are gone are solid and the days to come are hollow, so you can count the days left until the reset.
- **The white capsule is now.** It moves through today's segment.
- **Colour is usage, and only usage.** It fills clockwise, from deep to bright. Fill past the capsule means you're ahead of an even pace. Grey is time that has gone by unused.
- **The bar under the ring** is the 5-hour window, drawn the same way in five hour-long segments.
- **Tap a ring** to see when it resets.
- **Nothing inside the ring but the number means everything is current.** If readings stop arriving, the meter says so in orange.
- **Multiple model groups (Antigravity):** each model group is tracked separately. The ring shows the group with the highest weekly use, and the app lists all reported groups underneath (the sample screenshot shows `demo-alpha-models` and `demo-beta-models`).

## Preview vs. self-hosting

- **Hosted sample preview:** [pacedex.aniketshinde.dev](https://pacedex.aniketshinde.dev) is a static product page showing invented sample data. It does not connect to your accounts or run a Worker. The verified production alias serves the v2 `site/` deployment `dpl_2NsdjzrqWXvaT9vN1y4y1QSLwUSa` ([`docs/parity-v2/PUBLISH-EVIDENCE.md`](docs/parity-v2/PUBLISH-EVIDENCE.md) is the earlier historical snapshot from before promotion, when it was staged and production pointed to `dpl_D4NuQX2MK4euyThrMPhTCWkLPpx3`).
- **Local sample app:** run `npm install && npm run dev` to open the real app and Worker routes locally at `http://127.0.0.1:8791/#key=local-demo` with synthetic in-memory fixtures (Claude Code, Codex, and dual Antigravity model groups). No Cloudflare account or provider sign-in is used.
- **Self-hosted Worker:** follow **Set it up** below to deploy your own copy with live collectors.

## What you need

- An iPhone. Notifications need iOS 16.4 or later and the app added to your Home Screen.
- At least one of Claude Code, the Codex CLI or the Antigravity CLI, signed in on your computer.
- A free [Cloudflare](https://dash.cloudflare.com/sign-up) account.
- [Node.js](https://nodejs.org) 20 or later.
- Optional: [Scriptable](https://apps.apple.com/app/scriptable/id1405459188) (free) for the Home Screen widget.

## Set it up

1. **Clone and install:**
   ```sh
   git clone https://github.com/aniketqxp/pacedex.git
   cd pacedex
   npm install
   ```
2. **Run `npm run setup`.** It signs you in to Cloudflare if needed, makes the keys, deploys the Worker, and prints a QR code and a link.
3. **On your iPhone,** open the link in Safari, then tap **Share → Add to Home Screen**. The link signs the app in, so treat it like a password.
4. **Turn on the [collectors](collectors/README.md)** for the tools you use.
5. **Widget (optional):** in settings, tap **Copy script**. In Scriptable, make a new script named **Pacedex** and paste it in. Back in Pacedex, tap **Connect widget**, then add a medium Scriptable widget to your Home Screen.
6. **Notifications (optional):** in settings, tap **Turn on notifications**.

Setup can be run again at any time. It reuses the keys in `.secrets.local`.

## Notifications

Claude Code, Codex and Antigravity get their own notifications, and each one has its own switch. Antigravity is off until you turn it on, and each of its model groups is judged and reported separately:

| Notification | When it's sent |
| --- | --- |
| **Running out early** | You're on pace to hit the limit a day or more before it resets. |
| **Falling behind** | Half the week has gone and you've used less than half your usual share. |
| **Something's wrong** | There have been no updates for 6 hours. |
| **Weekly summary** (off by default) | The evening or morning before each service resets. |

Notifications are sent only between 8 and 10 AM or 6 and 9 PM in your phone's time zone. Each kind is sent at most once per service per week.

## How it works

```
 your computer                                Cloudflare Worker ──▶ Web Push
   collectors ──POST /api/ingest──▶  quota only  ──▶  KV
                                              ▲
 iPhone app / widget ──GET /api/usage─────────┘
```

- **Collectors** (`collectors/`) read quota from the official tools and push it. The Worker never contacts a provider.
- **The Worker** (`src/worker.js`, `src/ingest.js`) validates each reading against an exact list of fields and stores the latest one.
- **Notifications** (`src/notify.js`) are pure functions of the snapshot, the clock and what's already been sent, so the cron, the **Send test** button and the tests all run the same code. Web Push (`src/push.js`) is implemented directly on WebCrypto: VAPID signing ([RFC 8292](https://www.rfc-editor.org/rfc/rfc8292)) and payload encryption ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)). It's tested against the RFC's own example.
- **The app** (`public/index.html`) is a single HTML file with no build step. **The widget** (`public/widget/pacedex.js`) draws the same ring with Scriptable's drawing API.

## What it does with your accounts

Pacedex holds no provider credentials. It receives percentages, reset times, an observation time, model group names and which collector sent them. See [SECURITY.md](SECURITY.md) for the keys.

**Clear readings** in settings deletes a service's latest reading. A collector that is still on will send a new one.

Upgrading from a version with sign-ins? Read [the upgrade notes](docs/MIGRATION.md) first.

## Keeping your copy up to date

A template copy doesn't follow this repo automatically. To pull in changes:

```sh
git remote add upstream https://github.com/aniketqxp/pacedex.git
git pull upstream main --allow-unrelated-histories   # only the first time needs the flag
npm run setup
```

## Development

The app and widget layouts follow the services you use. Usage history is opt-in, with retention, deletion and export. The widget key reads current usage only; an optional separate history key can read and export history.

History collection starts **off**. When it is on, it covers Claude Code and Codex. Antigravity has its own **Include Antigravity** switch, also off until you choose it (including where history was already on), and records each model group as a separate series. In the actual app, open **History**, select retention (`1`, `3`, `6`, `12` or `24` months) and explicitly enable collection. History stays out of browser storage and the widget cache. Turning it off retains observations until expiry; **Delete all history** disables collection and clears recorded points. Export contains compact usage percentages and reset times, never provider sign-ins. Cloudflare KV's eventual consistency limits immediate cross-region deletion.

```sh
npm run dev      # real app/Worker with synthetic in-memory fixtures, loopback only
npm test         # provider, history, widget and existing notification/push tests
npm run check    # syntax checks and Node tests
npm run test:browser # real app interactions with the local fixture Worker
npm run screenshots # desktop/phone app and Scriptable harness captures
npm run deploy   # redeploy after changing code
```

The brand mark is generated by `brand/build.mjs`, so it uses the same ring geometry as the app.

## Licence

[MIT](LICENSE). Third-party fonts, icons and marks are listed in [NOTICE.md](NOTICE.md). Claude and Claude Code are trademarks of Anthropic. Codex and ChatGPT are trademarks of OpenAI. Antigravity is a trademark of Google. Their marks appear only to label each service's meter.
