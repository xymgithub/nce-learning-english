const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

test("renderShadow defines inScope before using it in row template", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const start = html.indexOf("function renderShadow()");
  const end = html.indexOf("function nextShadowIndex()", start);
  const body = html.slice(start, end);
  const def = body.indexOf("const inScope = new Set(shadowScopeIndices(c))");
  const use = body.indexOf("inScope.has(idx)");
  assert.ok(def >= 0, "inScope definition missing in renderShadow");
  assert.ok(use > def, "inScope used before definition in renderShadow");
});

test("sequence playback wraps inside scope instead of stopping at the end", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const start = html.indexOf("function nextShadowIndex()");
  const end = html.indexOf("function updateShadowMediaSession()", start);
  const body = html.slice(start, end);
  assert.ok(body.includes("scopeIdxs.filter((i) => i <= state.shadowIdx)"), "wrap-around candidates missing");
  assert.ok(!/本轮.*已播完/.test(html), "end-of-round stop toast must be gone");
  assert.ok(!html.includes("已是本轮最后一句"), "dock next must wrap, not stop");
});
