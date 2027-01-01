# Pacedex

Weekly Claude Code, Codex and Antigravity quota as rings on an iPhone, served from a Cloudflare Worker the owner runs.

## Run and check

- Run: `npm install`, then `npm run dev` for a local copy with sample data. `README.md` covers setup on a phone.
- Check: `python scripts/check.py`. It checks every script, runs the tests and opens the exhibit, the product page and the site. The fuller browser tests are `npm run test:browser`. Work joins only if nothing here that passes today stops passing.

## Where things live

- Current version: this public repo. Every task starts from it, and finished work goes straight into it.
- Old unsorted changes: kept privately by the owner, not in this repo.
- Data: Live readings are in the owner's own Cloudflare storage.

## Decisions

- 2026-12-31: The line starts from the public v2 release plus two later setup fixes. Earlier parity branches were the drafts of that release.
- 2026-12-31: Release evidence for v2 is in `docs/parity-v2/`.

## Tried, not kept

