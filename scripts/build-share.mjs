// Builds docs/share/: the offline exhibit with system fonts only, plus notices.
// Run after editing docs/exhibit/index.html: node scripts/build-share.mjs
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const sha = (text) => createHash("sha256").update(text).digest("hex");

function swap(text, pattern, replacement) {
  const out = text.replace(pattern, replacement);
  if (out === text) throw new Error(`share build: nothing matched ${pattern}`);
  return out;
}

export function shareHtml(source) {
  let html = swap(source, / {2}@font-face \{[^}]*\}\n/, "");
  html = swap(html, /"Geist", /g, "");
  return swap(
    html,
    /<span>Licence: MIT .*<\/span>/,
    '<span>Licence: <a href="LICENSE">MIT</a> · <a href="NOTICE.md">Notices and trademarks</a> · System fonts, no font files included</span>',
  ).replace("</style>", "  footer a { color: inherit; }\n</style>");
}

export function shareFiles() {
  const source = read("docs/exhibit/index.html");
  const files = {
    "index.html": shareHtml(source),
    LICENSE: read("LICENSE"),
    "NOTICE.md": read("NOTICE.md"),
  };
  files["PROVENANCE.md"] = `# Share candidate provenance

A standalone, offline page. Every usage value in it is invented.

- Built by \`scripts/build-share.mjs\` from \`docs/exhibit/index.html\` (SHA-256 \`${sha(source)}\`).
- \`LICENSE\` and \`NOTICE.md\` are verbatim copies from the project root. The notice covers the
  whole project; the font, icon and service-mark files it lists are **not** included here.
- No font files are included. Text uses the viewer's system fonts.

## Why the Geist font is left out

The project's \`public/fonts/geist-OFL.txt\` is headed "Copyright (c) 2023 Vercel, in
collaboration with basement.studio", while the name table of \`public/fonts/geist.woff2\`
(version 1.900) says "Copyright 2024 The Geist Project Authors". The font has not been
compared with an upstream release. Until that is resolved it is not redistributed here.

## Files

| File | SHA-256 |
| --- | --- |
${Object.entries(files).map(([name, text]) => `| \`${name}\` | \`${sha(text)}\` |`).join("\n")}
`;
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = new URL("docs/share/", root);
  mkdirSync(out, { recursive: true });
  for (const [name, text] of Object.entries(shareFiles())) {
    writeFileSync(new URL(name, out), text);
    console.log(sha(text), Buffer.byteLength(text), fileURLToPath(new URL(name, out)));
  }
}
