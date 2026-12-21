import test from "node:test";
import assert from "node:assert/strict";
import { locate, project } from "../web/loway-pointers.js";

test("position follows the same block across viewport sizes and scrolling", () => {
  const sender = new Float32Array([8, 100, 120, 800, 60, 9, 100, 180, 800, 30]);
  const point = locate(sender, 300, 195);
  assert.deepEqual(point, { block: 9, x: 250, y: 500 });
  const receiver = new Float32Array([9, 40, 80, 400, 60]);
  assert.equal(project(receiver, point).transform, "translate(140px,110px)");
  receiver[2] -= 30;
  assert.equal(project(receiver, point).y, 80);
  assert.equal(project([], point), undefined);
});

test("ignore chrome, empty blocks and malformed remote coordinates", () => {
  const rows = [0, 80, 100, 400, 24, 1, 80, 124, 0, 0];
  assert.equal(locate(rows, 10, 105), undefined);
  assert.equal(locate(rows, 200, 20), undefined);
  assert.equal(locate(rows, 80, 150), undefined);
  for (const x of [NaN, 1001, -1, "1", null, Infinity]) {
    assert.equal(project(rows, { block: 0, x, y: 10 }), undefined);
  }
});

test("publish only to an active shared document and keep the last sample", async t => {
  const { pointers } = await import("../web/loway-pointers.js");
  const listeners = {}, sent = [], peers = [];
  const note = { id: "a", rows: [1, 0, 100, 100, 100] };
  let tick;
  const browser = {
    window: {}, document: { addEventListener() {} }, navigator: { onLine: true },
    matchMedia: () => ({ matches: false }),
    addEventListener: (name, handler) => { listeners[name] = handler; },
    setInterval: cb => { tick = cb; },
  };
  for (const [key, value] of Object.entries(browser)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  pointers(null, "me", () => note, () => peers, data => { sent.push(data); return true; });
  const move = x => listeners.pointermove({
    target: { tagName: "CANVAS", closest: () => null }, timeStamp: 100 + x, clientX: x, clientY: 150,
  });
  tick();
  move(10);
  tick();
  assert.equal(sent.length, 0);
  peers.push({ uid: "me", noteId: "a", ts: { toMillis: Date.now } },
    { uid: "other", noteId: "b", ts: { toMillis: Date.now } });
  move(20);
  tick();
  assert.equal(sent.length, 0);
  peers[1].noteId = "a";
  tick();
  move(30);
  move(31);
  tick();
  assert.deepEqual(sent, [[{ block: 1, x: 310, y: 500 }]]);
  move(110); // crossing blank space must not clear the last pointer
  tick();
  assert.equal(sent.length, 1);
  listeners.blur();
  assert.equal(sent[1], null);
  move(40);
  note.id = "b";
  tick();
  assert.equal(sent.length, 2);
});
