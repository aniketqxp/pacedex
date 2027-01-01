# Pacedex public release manifest

- Repository: https://github.com/aniketqxp/pacedex
- Target branch: release/public-v2 (not pushed when this was written)
- Commit: 2324819682f8bcd190a0f504545386bc369fe762
- Exact parent (public main): 2ce9735837f2a34e4da25a43e36a52f650157c3a
- Tree: 1070341b5d141773275c6f8b328c508f0c2d5500
- Change:  60 files changed, 2395 insertions(+), 755 deletions(-)

## Tests (recorded during preparation, not rerun for this manifest)

- Node tests: 72 of 72 passed on the final commit.
- Browser tests: 5 of 5 passed, before two test files were renamed.
- Worker dry-run bundle: completed, before the same renames.
- Product page at 1100px and 390px: status 200, no broken images, failed requests or horizontal overflow.
- Not verified: readings from a signed-in account, real iPhone push delivery, native widget rendering.

## Publish only this commit

    git push --no-follow-tags origin 2324819682f8bcd190a0f504545386bc369fe762:refs/heads/release/public-v2

Do not use --all, --mirror, --force or tags.

## Page screenshots (SHA-256, untracked, invented sample data)

- final-site-desktop.png: eb5cd29e92d4a05445cc0f809c0e91806fd607b9f916b15d2ab4248471f13dc3
- final-site-mobile.png: c4776a6eef7d0c6122bd10a9a9cc410c6f72bf299a64a4a30e1066c879606f70

## Site files in the commit (SHA-256 of committed bytes)

| File | SHA-256 |
|---|---|
| site/assets/app-desktop.png | f0346c84160d82b25521ed0074341e8490417853651f25a710661c8ef5b8be72 |
| site/assets/app-mobile.png | 4edff48c7452eb06e98cc7b6384d64b774d0beb20ae14722e9e166d2cf692526 |
| site/assets/geist-OFL.txt | 930853ee1daa68554d9e35c8a9175affb74f699fad9a5da6ee5ebe76379d9137 |
| site/assets/geist.woff2 | 5c5588027e59e74e205b9d6c7fd877b261091cee367f6bb3a8d505da14cae512 |
| site/assets/history-consent.png | 9e88d9392a8ead14dc91644613975e6357e74113bb1902d634334adbf52a64aa |
| site/assets/history-group.png | 01a1cfb6e1d424373f3134ee61d37e668418bb768cfe2b44f108dc0ca5294ca8 |
| site/assets/logo.svg | 363716996b4e96f2458aab35ceca939836b2bcb6c88676c8d214746c1f849b8f |
| site/assets/widget.png | 4f57a5a008316dc11f2efdc23362121a4877f286883d2f22b14c9e8e4dbee338 |
| site/index.html | 72798b906df38ed91e26993ffa6415bc46107041af214762a993895c19db31fd |
| site/vercel.json | a159ba87ef8a14932ec33cbba2f4eb40286c0e70877e727e8a596ea372c0b954 |

## Changed files (status against parent)

```
D	.github/workflows/codex-usage.yml
M	.gitignore
A	AGENTS.md
A	BRAND.md
M	NOTICE.md
M	README.md
M	SECURITY.md
A	collectors/README.md
A	collectors/antigravity.mjs
A	collectors/claude-statusline.mjs
A	collectors/codex.mjs
A	collectors/lib.mjs
A	docs/MIGRATION.md
A	docs/screenshots/desktop.png
A	docs/screenshots/mobile.png
A	docs/screenshots/widget.png
M	package-lock.json
M	package.json
A	playwright.config.mjs
A	public/history-view.js
M	public/index.html
A	public/providers.js
M	public/sw.js
M	public/widget/pacedex.js
A	scripts/capture-site.mjs
A	scripts/capture-widget.mjs
A	scripts/check-site.mjs
A	scripts/lib/agy-usage.synthetic.json
A	scripts/lib/fake-agy.mjs
A	scripts/lib/fake-app-server.mjs
A	scripts/lib/fixtures.mjs
A	scripts/lib/scriptable-harness.mjs
A	scripts/local-server.mjs
D	scripts/relay.mjs
M	scripts/setup.mjs
A	scripts/verify-live.mjs
A	site/assets/app-desktop.png
A	site/assets/app-mobile.png
A	site/assets/geist-OFL.txt
A	site/assets/geist.woff2
A	site/assets/history-consent.png
A	site/assets/history-group.png
A	site/assets/logo.svg
A	site/assets/widget.png
A	site/index.html
A	site/vercel.json
A	src/history.js
A	src/ingest.js
M	src/notify.js
M	src/worker.js
A	test/antigravity-quota.test.js
A	test/collectors.test.js
A	test/history-view.test.js
A	test/history.test.js
A	test/notify-providers.test.js
A	test/providers.test.js
A	test/verify-live.test.js
A	test/widget.test.js
A	tests-browser/app.pw.mjs
M	wrangler.jsonc
```
