# Parity Notes

This document records the read-only source comparison between the public **Pacedex** repository and the tracked source of a separate private reference application. No `.env` files, credentials, real usage data, logs, or private endpoints were inspected or copied.

## Ported safe generic improvements (branch: `parity-exhibit`)

1. **`public/widget/pacedex.js`**
   - Draw the background image again on a full-size root stack (`w.setPadding(0, 0, 0, 0)`, `root.setPadding(0, PAD, 0, PAD)`) to counter a grey background film that could wash out the widget on newer iOS (not verified on a device here) (preserving Pacedex's `BASE`, `key`, and UI copy).
   - Wrap each ring status line (`state.label`, `state.value`) in a horizontal stack flanked by spacers so Scriptable centers both lines inside the ring instead of left-aligning them inside a vertical stack.
2. **`public/index.html`**
   - Replace the hardcoded disconnect confirmation ternary with a `PROVIDERS.find((p) => p.id === unlink).name` lookup.
3. **`public/sw.js`**
   - Update fallback push notification `title`/`tag` from `"Usage"`/`"usage"` to `"Pacedex"`/`"pacedex"` and bump `CACHE` to `"pacedex-shell-v2"`.
4. **Pure rolling-history module & synthetic viewer (`src/history.js`, `test/history.test.js`, `docs/exhibit/index.html`)**
   - Added a zero-dependency, pure generic rolling-history module (`src/history.js`) implementing the compact `[minute, weekly %, 5-hour %, weekly reset, 5-hour reset]` tuple schema, service allowlist validation (`claude`, `codex`), 5-minute reset-jitter deduplication, monotonic bounded append (`MAX_POINTS_PER_MONTH`), UTC rolling-month filtering (`MONTHS_MAX = 24`), deterministic retention key pruning (`pruneMonths`), and daily/weekly reset-aware bar aggregation (`seriesOf`, `dayTotals`, `meanOf`, `niceMax`).
   - Kept real data collection **off by default** (`HISTORY_COLLECTION_DEFAULT = false`): no KV reads/writes, no `/api/history` endpoint, and no `localStorage` history caching were wired into `src/worker.js` or `public/index.html`.
   - Added an interactive synthetic Rolling History viewer to the offline exhibit (`docs/exhibit/index.html`) with service tabs (`Claude Code` / `Codex`), `Days` / `Weeks` rolling window toggles, average dashed rule, and selectable bar details using invented data only.

5. **Optional synthetic compact widget preview (`public/widget/pacedex.js`)**
   - Ported the generic three-column sizing, flexible gaps, and ring-width centered headers from the tracked widget. Existing logos remain 18 points; compact headers show the name if a logo is unavailable.
   - The default remains two providers. To preview a third invented reading after connecting the widget, edit `SHOW_SYNTHETIC_PROVIDER` to `true` in the Scriptable script. The example is generated in memory, has no logo download, and is never added to the saved snapshot. It does not add a real provider or change data collection, storage, or APIs.
   - `test/widget.test.js` exercises both layouts at every supported size bucket using a mocked Scriptable environment and synthetic snapshots. Actual iOS rendering has not been verified here.

## Deferred substantive parity decisions (not ported)

These features from the reference application require explicit product, storage, or provider decisions before adding them to public Pacedex:

- **Persistent rolling usage history integration (Worker KV writes, `/api/history`, app History sheet UI)**: `src/history.js` provides the tested pure logic and `docs/exhibit/index.html` provides a synthetic preview, but persistent KV storage (`history:<service>:<YYYY-MM>`), explicit opt-in UX, Worker authorization/retention enforcement in production, `localStorage` caching, and export/deletion UX are **not integrated or verified**. Note: Pacedex's Worker is single-owner bearer-key auth (not multi-user).
- **Antigravity as an optional third provider**: adds a third service (`antigravity`), local linking helper (`scripts/link-antigravity.mjs`), third-ring responsive CSS layout (`#meters.three`), `services.antigravity` notification preference, and a real third-provider widget integration. The isolated compact widget geometry is available only with an invented example as described above. Real provider support needs separate product and integration decisions.

## Licensing & provenance

- All Pacedex code, brand mark, and documentation remain under the [MIT License](../LICENSE).
- Third-party assets (Geist font under SIL OFL 1.1, Lucide icons under ISC, LobeHub icon drawings under MIT) remain governed by [NOTICE.md](../NOTICE.md).
- The offline exhibit in [`docs/exhibit/index.html`](exhibit/index.html) uses synthetic numbers only and is excluded from the Cloudflare Worker bundle (`wrangler.jsonc` serves `./public` only).
