import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shareFiles } from "../scripts/build-share.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("committed share candidate matches a fresh build", () => {
  for (const [name, text] of Object.entries(shareFiles())) {
    assert.equal(read(`docs/share/${name}`), text, `${name} is stale: run node scripts/build-share.mjs`);
  }
});

test("share page is self-contained, font-free and discloses synthetic data", () => {
  const html = shareFiles()["index.html"];
  assert.doesNotMatch(html, /@font-face|Geist|woff|url\(\s*["']?(?!#)[^$]|https?:\/\/|<link|<script[^>]+src=/i);
  assert.match(html, /Synthetic Data Only/);
  assert.match(html, /every usage value on this page is invented/);
  assert.doesNotMatch(html, /iOS \d|\d+\/\d+ unit tests/i);
});
