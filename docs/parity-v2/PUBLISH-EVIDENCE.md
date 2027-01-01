# PaceDex v2 publish evidence

Approved by the owner at 03:34 ET. Checked at about 03:39 ET.

## GitHub
- Repository: https://github.com/aniketqxp/pacedex (public)
- main before: 2ce9735837f2a34e4da25a43e36a52f650157c3a
- main after: 2324819682f8bcd190a0f504545386bc369fe762
- Tree: 1070341b5d141773275c6f8b328c508f0c2d5500; single parent, one new commit
- Normal fast-forward of that one ref. No force, tags or other refs.
- Before push: the 60 changed paths matched the manifest; a pattern scan found no private references or credential tokens.
- No workflow run was started for the new commit.

## Vercel (staged, not promoted)
- Project: aniket-pacedex (prj_sZGQUOhnZeNv42WNxYBvxIAAOEyd), no Git link
- Stage ID: dpl_2NsdjzrqWXvaT9vN1y4y1QSLwUSa
- Stage URL: https://aniket-pacedex-54cuhq4cn-aniketqxps-projects.vercel.app
- State: READY / STAGED, target production, source cli, no aliases
- Source: exactly 10 files exported from the commit's site/ tree. Vercel's file SHA-1 digests equal the local ones; local SHA-256 values match the manifest 10/10.
- Production is unchanged: pacedex.aniketshinde.dev and aniket-pacedex.vercel.app still serve dpl_D4NuQX2MK4euyThrMPhTCWkLPpx3.
- An earlier non-production deployment, dpl_51ApbeRxEHfwNrgUjjGS55vdP2yw, was already on the project with no commit recorded. It was not touched.

## Side effect
- The commit removes .github/workflows/codex-usage.yml, so the scheduled codex-usage-relay workflow is no longer registered. A live Worker still on the previous release may stop receiving Codex readings until upgraded (docs/MIGRATION.md).

## Not done
- No promotion, domain change, Cloudflare change or signed-in provider test.
- The stage URL was not opened in a browser; verification used Vercel's API.
