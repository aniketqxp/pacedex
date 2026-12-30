import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { PROVIDERS } from "../public/providers.js";
import { render } from "../scripts/lib/scriptable-harness.mjs";

const source = await readFile(new URL("../public/widget/pacedex.js", import.meta.url), "utf8");
const now = Date.now();
const snapshot = () => ({ claude: { linked: true, fetched_at: now, weekly: { used_percent: 0, resets_at: new Date(now + 864e5).toISOString() } }, codex: { linked: true, fetched_at: now, weekly: { used_percent: 58, resets_at: new Date(now + 864e5).toISOString() } } });

function texts(node) { return [node.text, ...(node.children || []).flatMap(texts)].filter((v) => v !== undefined); }
function cols(widget) { return widget.children[0].children[0].children.filter((n) => n.children); }

for (const [width, ww, wh] of [[320,292,141],[375,329,155],[390,338,158],[414,360,169],[428,364,170]]) {
  for (const [parameter, n] of [["claude",1],["claude,codex",2],["",3]]) {
    test(`layout fits ${n} columns at ${width} points`, async () => {
      const { widget } = await render({ width, parameter });
      const columns = cols(widget);
      assert.equal(columns.length, n);
      const ring = Math.floor(Math.min((ww - 36 - (n - 1) * (n > 2 ? 10 : 16)) / n, wh - 18 - 24));
      for (const col of columns) {
        const meter = n > 2 ? col.children[3] : col.children[3].children[1];
        assert.equal(meter.size.width, ring);
        assert.equal(meter.size.height, ring);
      }
      assert.deepEqual(widget.padding, [0,0,0,0]);
    });
  }
}
test("registry mirrors the public display descriptors", async () => {
  const literal = source.match(/const PROVIDERS = (\[[\s\S]*?\]);/)[1];
  const actual = JSON.parse(JSON.stringify(vm.runInNewContext(literal)));
  assert.deepEqual(actual, PROVIDERS.map(({id,name,supported,staleMin,stops,dim,line}) => ({id,name,supported,staleMin,stops,dim,line})));
});
test("antigravity renders its own ring and group label without asking for a mark", async () => {
  const antigravity = { linked: true, fetched_at: now, group: "group-a", groups: [{ id: "group-a" }, { id: "group-b" }], weekly: { used_percent: 47, resets_at: new Date(now + 864e5).toISOString() } };
  const { widget, requests } = await render({ snap: { ...snapshot(), antigravity }, assets: true });
  assert.equal(cols(widget).length, 3);
  assert.ok(texts(cols(widget)[2]).includes("47"));
  assert.ok(texts(cols(widget)[2]).includes("group a"));
  assert.ok(cols(widget)[2].children[3].backgroundImage.operations.length > 0);
  assert.ok(requests.every((u) => !u.includes("antigravity") && !u.includes("history")));
});
test("selection accepts known ids and defaults for unrecognized values", async () => {
  assert.equal(cols((await render({ parameter: "bogus,codex,codex" })).widget).length, 1);
  assert.equal(cols((await render({ parameter: "bogus" })).widget).length, 3);
});
test("current zero, unlinked, relink, error, waiting, stale, reset and unknown states", async () => {
  for (const [entry, expected] of [
    [snapshot().claude,"0"], [{linked:false},"linked"], [{linked:true,needs_relink:true},"expired"],
    [{linked:true,error:"offline"},"error"], [{linked:true},"data"],
    [{linked:true,fetched_at:now-7200000,weekly:{used_percent:42}},"ago"],
    [{linked:true,fetched_at:now,weekly:{used_percent:42,resets_at:new Date(now-1).toISOString()}},"pending"],
    [{linked:true,fetched_at:now,weekly:{}},"unknown"],
  ]) {
    const { widget } = await render({ parameter:"claude", snap:{claude:entry} });
    assert.ok(texts(widget).some((t) => t.includes(expected)), `${expected}: ${texts(widget)}`);
    if (["pending","ago"].includes(expected)) assert.ok(!texts(widget).includes("42"));
  }
});
test("offline uses only matching identity cache and corrupted cache is safe", async () => {
  const first = await render();
  assert.ok(first.files.has("pacedex-snapshot.json"));
  const offline = await render({ keys:first.keys, files:first.files, fail:true });
  assert.ok(texts(offline.widget).includes("58"));
  first.files.set("pacedex-snapshot.json", "bad json");
  assert.ok(texts((await render({ keys:first.keys, files:first.files, fail:true })).widget).includes("Can't reach Pacedex"));
});
test("changed base, key, or reconnect clears the snapshot", async () => {
  for (const query of [{base:"https://other.invalid",key:"fake-key"},{base:"https://example.invalid",key:"other"},{base:"https://example.invalid",key:"fake-key"}]) {
    const first = await render();
    const next = await render({ keys:first.keys, files:first.files, fail:true, query });
    assert.ok(texts(next.widget).includes("Can't reach Pacedex"));
    assert.ok(!next.files.has("pacedex-snapshot.json"));
  }
});
test("unauthorized clears cache instead of displaying old usage", async () => {
  for (const fail of [false,true]) {
    const first = await render();
    const next = await render({ keys:first.keys, files:first.files, statusCode:401, fail });
    assert.ok(texts(next.widget).includes("Reconnect in Pacedex's settings"));
    assert.ok(!next.files.has("pacedex-snapshot.json"));
  }
});

test("session values and reset pending are independent of the weekly reading", async () => {
  const current = snapshot();
  current.claude.session = { used_percent: 0, resets_at: new Date(now + 3600000).toISOString() };
  let result = await render({ parameter: "claude", snap: current });
  assert.ok(texts(result.widget).some((t) => t.startsWith("5h 0%")));
  current.claude.session = { used_percent: 70, resets_at: new Date(now - 1000).toISOString() };
  result = await render({ parameter: "claude", snap: current });
  assert.ok(texts(result.widget).includes("5h reset pending"));
  assert.ok(!texts(result.widget).some((t) => t.includes("70%")));
});

test("optional synthetic assets preserve actual layout and ring drawing operations", async () => {
  const { widget } = await render({ assets: true });
  assert.equal(widget.backgroundImage.asset, "bg-dusk");
  const columns = cols(widget);
  assert.equal(columns[0].children[1].children[1].image.asset, "claude");
  assert.equal(columns[1].children[1].children[1].image.asset, "codex");
  assert.ok(columns[0].children[3].backgroundImage.operations.length > 0);
});

test("current session remains visible when weekly is unknown or reset pending", async () => {
  for (const weekly of [undefined, {used_percent: 60, resets_at: new Date(now - 1000).toISOString()}]) {
    const entry = { linked: true, fetched_at: now, weekly, session: { used_percent: 12, resets_at: new Date(now + 3600000).toISOString() } };
    const { widget } = await render({ parameter: "claude", snap: {claude: entry} });
    assert.ok(texts(widget).some((t) => t.startsWith("5h 12%")));
    assert.ok(!texts(widget).includes("60"));
  }
});
test("session is hidden for a stale or unavailable provider", async () => {
  for (const fields of [{fetched_at: now - 7200000}, {availability:"unavailable"}, {needs_relink:true}, {error:"offline"}]) {
    const entry = { linked:true, fetched_at:now, weekly:{used_percent:1}, session:{used_percent:12}, ...fields };
    const {widget} = await render({parameter:"claude",snap:{claude:entry}});
    assert.ok(!texts(widget).some((t) => t.startsWith("5h 12%")));
  }
});
