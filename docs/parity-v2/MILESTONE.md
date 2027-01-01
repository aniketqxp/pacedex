# Product parity milestone 1

This branch starts directly from public `main` at `2ce9735`. No exhibit commits, private repository history, private hostnames, private UI authentication, records or provider credentials were imported. The comparison was limited to current reference source and the earlier safe pure-history/widget artifacts. Nothing was deployed, pushed or merged.

## Reconciled source findings

| Current source evidence | Product decision and implementation |
| --- | --- |
| Reference app `PROVIDERS`, `render`, `weekRing`, `sessionBar`: three named definitions, optional third column, seven-day rings and five-hour bars tied to reported resets | Registry-driven app and standalone widget; configurable visible columns; preserve public PaceDex colors and self-hosted configuration. Antigravity is visibly unavailable, never an invented live reading. |
| Reference Worker third adapter requires a non-public interface and proprietary-client behavior | Excluded the adapter, linking helper, sign-in flow, assets and network calls. No additional live provider integration is claimed. A registry entry alone cannot activate an adapter. |
| Reference telemetry dashboard `classifyProvider`, `cycleType`, `buildPools`: groups submitted rows by names and pairs session/weekly pools | These classifiers are not evidence of supported provider usage APIs. Additional labels were not turned into fabricated live rings. Preserve reported reset times rather than derive a new reset from the last update. |
| Reference widget `fit`, `meter`, `status`: width buckets, compact columns, flexible spacing, centered status text, root background | Port generic geometry to the actual Scriptable script; preserve existing Keychain keys and configurable host. Add cache identity isolation, safe corrupt-cache fallback and unauthorized-cache clearing. |
| Reference history `pointOf`, `changed`, `record`, `readHistory`: compact minute/percentage/reset observations, reset-jitter deduplication, monthly KV buckets | Integrate sanitized history into the real Worker and app. Collection starts off, only begins with subsequent successful readings, and is bounded to 10,000 points per provider/month and 1–24 UTC calendar months. No backfill. |
| Reference app history view: daily changes, reset-window peaks, service tabs | Add an in-app History dialog with daily observed changes, weekly peaks, selected-bar details, retention, JSON export and deletion. Retained data is held in page memory, never browser history storage or widget cache. |
| Reference notification module: per-provider preferences, local morning/evening windows, weekly pace and deduplication | Preserve the existing two supported provider behaviors and switches. Derive supported services from the registry. Suppress pace/test percentages for failed, stale, malformed, future or expired readings. Unavailable providers cannot notify. |

## Working behavior

- The actual app renders one or more selected provider meters on desktop and phone. The default includes Claude Code, Codex and an honest Antigravity unavailable state. Settings can retain the original two-column selection. No fake provider is added.
- Both existing providers distinguish unlinked, waiting, relink required, update failed, stale, current, missing and reset-pending states. Missing percentages are not zero. A valid 5-hour reading can remain visible while a weekly window awaits reset.
- Explicit Codex duration metadata wins over positional assumptions. A lone weekly window cannot also become a 5-hour reading. Invalid percentages do not become fabricated zeroes.
- History has independent switches and is off on a fresh install. Disabling collection preserves retained observations; deletion disables collection and changes a separate deletion generation before cleanup. Delayed settings saves cannot roll that marker back. Exports contain only version/timestamp/settings and compact allowlisted usage tuples.
- Existing `key`, `snapshot`, notification preference fields and Scriptable Keychain names remain compatible. Provider visibility uses a new namespaced preference. Changing/forgetting a key clears rendered/cached readings, and responses from earlier auth sessions are discarded.
- App dialog focus is contained; ring reset details work with keyboard, and reduced-motion preferences are respected.

## Access boundaries

| Key | Access |
| --- | --- |
| `APP_KEY` | Existing app operations and history settings/read/export/delete |
| `WIDGET_KEY` | `GET /api/usage` only; no history, exports or preferences |
| `HISTORY_KEY` (optional) | `GET /api/history` and `GET /api/history/export` only |
| `RELAY_KEY` | Existing relay routes only |

Use different random values for each configured key. Configure the optional history reader through `npx wrangler secret put HISTORY_KEY`; it is not required for the app, never embedded in the widget and never returned by the app API. Existing setup and provider sign-in configuration remain intact.

## Local verification and evidence

```sh
npm ci
npm run check
npm run test:browser
npm run screenshots
npx wrangler deploy --dry-run --outdir .local-preview/worker
npm run dev
```

`npm run dev` serves the real app and Worker routes at loopback port 8791 with a conspicuous synthetic-fixture banner. The printed local unlock link uses a public test value. All storage is in memory; provider connection routes are blocked and no cron is started. It never uses deployment credentials. Restarting restores the invented fixtures. For browser tests use installed Chrome, set `CHROME_PATH`, or install Playwright Chromium with `npx playwright install chromium`.

The synthetic Node suites cover provider states and reset math, invalid normalization, history opt-in/auth/retention/deletion generations/failure isolation, daily/weekly aggregation, notification pacing and widget layout at five width buckets with one/two/three columns. Browser tests exercise the actual Worker-backed app, preferences, export/delete, reset and failure states, keyboard interactions, session isolation and desktop/phone layout.

Verified locally on 2026-12-30: **60 Node tests passed**, **5 browser tests passed**, Worker dry-run bundle succeeded, `git diff --check` passed, and the public-candidate text scan found no private source paths/hostnames, prohibited third-provider interfaces or obvious private-credential forms. No real provider login, network usage fetch or native device was used.

| Evidence | Desktop | Mobile |
| --- | --- | --- |
| Actual app, synthetic local Worker | [Desktop](milestone/app-desktop.png) | [Phone](milestone/app-mobile.png) |
| Actual app history | [Desktop](milestone/history-desktop.png) | [Controls](milestone/history-mobile.png), [chart/actions](milestone/history-mobile-chart.png) |
| Actual Scriptable code/drawing commands rendered by browser harness | [Wide canvas](milestone/widget-desktop.png) | [Phone-size widget](milestone/widget-mobile.png) |

Widget evidence is generated by executing the shipped Scriptable file in a mocked runtime and translating its resulting stack tree and drawing operations. It is not a native iOS screenshot. The app captures are real browser screenshots. All shown readings are invented fixtures.

## Concrete remaining gaps

1. **Antigravity:** unavailable until a clearly authorized supported usage interface is identified separately. There is no working Antigravity adapter in this milestone; no sign-in/client impersonation or protected endpoint use was ported. Other dashboard telemetry labels likewise do not establish integrations.
2. **Native device validation:** Scriptable/iOS rendering, background refresh scheduling, material tint, device-specific text metrics and Home Screen push delivery still need real-device verification. Desktop/mobile browser layout and mocked Scriptable geometry pass locally.
3. **History consistency:** Cloudflare KV is eventually consistent. The separate deletion generation prevents the tested in-flight-write and stale-settings rollback cases under a consistent view, but cannot promise immediate deletion across regions. A stale writer can leave retired physical data until its original bucket expiry, even though a reader observing the new marker cannot expose it. Strong global deletion/atomic appends require a strongly consistent coordinator/storage milestone.
4. **Retention changes:** reads and scheduled maintenance enforce the selected rolling UTC-month window and reductions prune immediately. Existing bucket TTLs are not rewritten by a preference change, avoiding a concurrent-read/write overwrite. Extending retention does not recover already expired data or extend an existing untouched bucket's original expiry. If maintenance stops, shortened-retention physical data may survive until its original TTL. Calendar-month retention is not a fixed count of days.
5. **History completeness:** daily bars include only observable same-day increases; multi-day gaps remain unallocated and corrections do not count twice. Weekly bars are observed peaks, not exact totals. The 5-hour values/reset times are retained/exported but do not yet have a separate historical chart. Large histories use fixed 14-day / 12-window views rather than the reference's scrolling chronology.
6. **Widget detail:** compact three-column widgets show the weekly ring and a current 5-hour percentage; full segmented 5-hour bars and full reset detail remain app features. The standalone widget registry is duplicated intentionally for offline portability and checked against the shared registry in tests.
7. **Provider live checks:** existing public provider integrations were preserved, with parsing correctness fixes, but no live accounts or provider network calls were used for validation. No upstream API availability or authorization change is asserted.

This is a first usable product milestone, not a claim of full parity or a release/deployment.
