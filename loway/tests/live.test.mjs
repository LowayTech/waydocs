import assert from "node:assert/strict";
import test from "node:test";
import { live } from "../web/loway-live.js";

// A small in-memory Realtime Database, imported by loway-live.js in place of the Firebase SDK. Like the real one,
// it drops an entry and forgets its onDisconnect when the socket falls, and refuses an entry without `n`.
const fake = `
const s = globalThis.LIVE_FAKE;
export const getDatabase = () => ({});
export const ref = (_, path) => path;
export const child = (path, key) => path + "/" + key;
export const goOffline = () => { s.offline = true; };
export const onValue = (_, f) => { s.connected.add(f); queueMicrotask(() => f({ val: () => s.up })); return () => s.connected.delete(f); };
export const set = async (path, v) => { if (s.hang) return new Promise(() => {}); if (s.deny || !v.n) throw new Error("denied"); s.data.set(path, v); };
export const update = async (path, v) => { const next = { ...s.data.get(path), ...v }; if (!next.n) throw new Error("denied"); s.data.set(path, next); };
export const remove = async (path) => { s.data.delete(path); };
export const onDisconnect = (path) => ({ remove: async () => { s.gone.add(path); }, cancel: async () => { s.gone.delete(path); } });
export const onChildAdded = () => () => {}, onChildChanged = onChildAdded, onChildRemoved = onChildAdded;
`;
const cdn = "data:text/javascript," + encodeURIComponent(fake) + "//";
const settle = () => new Promise(r => setTimeout(r, 20));
const state = globalThis.LIVE_FAKE = {};
const open = (over = {}) => {
  Object.assign(state, { up: true, deny: false, hang: false, offline: false, data: new Map(), gone: new Set(), connected: new Set() }, over);
  return live({ app: {}, cdn, uid: "me", nick: "Ana", databaseURL: "https://example.invalid" });
};
const mine = () => [...state.data].filter(([path]) => path.endsWith("/me") && !path.includes("_check")).map(([, v]) => v);
const connection = (up) => {
  state.up = up;
  if (!up) { for (const path of state.gone) state.data.delete(path); state.gone.clear(); }
  for (const f of [...state.connected]) f({ val: () => up });
};

test("a dropped connection puts this person back in the room, and the server removes them again later", async () => {
  const ch = await open();
  ch.join("note"); await settle();
  ch.caret(3, 7); await settle();
  assert.deepEqual(mine(), [{ n: "Ana", b: 3, o: 7 }]);
  connection(false);
  assert.deepEqual(mine(), []);
  connection(true); await settle();
  assert.deepEqual(mine(), [{ n: "Ana", b: 3, o: 7 }]);
  ch.caret(4, 1); await settle();
  assert.deepEqual(mine(), [{ n: "Ana", b: 4, o: 1 }]);
  connection(false);
  assert.deepEqual(mine(), []);
});

test("without permission or an answer, the Firestore presence is used", async (t) => {
  assert.equal(await open({ deny: true }), null);
  assert.equal(state.offline, true);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const waiting = open({ hang: true });
  for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
  t.mock.timers.tick(6001);
  assert.equal(await Promise.race([waiting, new Promise(r => setImmediate(() => r("still waiting")))]), null);
});
