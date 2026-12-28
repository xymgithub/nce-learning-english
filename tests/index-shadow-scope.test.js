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
