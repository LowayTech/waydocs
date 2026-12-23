// What app.html asks of the browser before it loads the editor: node --test loway/tests/app.test.mjs
import test from "node:test"; import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../web/app.html", import.meta.url), "utf8");
const canDraw = (gpu, gl) => new Function("navigator", "document", `${page.match(/async function canDraw\(\)[\s\S]*?\n  }/)[0]}; return canDraw();`)({ gpu }, { createElement: () => ({ getContext: (kind) => (kind === "webgl2" ? gl : null) }) });

test("the editor loads where the browser draws with WebGPU or WebGL2", async () => {
  const adapter = { requestAdapter: async () => ({}) }, none = { requestAdapter: async () => null }, broken = { requestAdapter: async () => { throw new Error("x"); } };
  assert.equal(await canDraw(adapter, null), true); assert.equal(await canDraw(undefined, {}), true); assert.equal(await canDraw(none, {}), true);
  assert.equal(await canDraw(undefined, null), false); assert.equal(await canDraw(none, null), false); assert.equal(await canDraw(broken, null), false);
});
