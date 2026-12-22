import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { accessOf, live, share } from "../web/loway-live.js";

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
export const update = async (path, v) => { const next = { ...s.data.get(path), ...v }; if (!next.n) throw new Error("denied"); if (s.deny) throw new Error("denied"); s.data.set(path, next); };
export const remove = async (path) => { s.data.delete(path); };
export const onDisconnect = (path) => ({ remove: async () => { s.gone.add(path); }, cancel: async () => { s.gone.delete(path); } });
export const onChildAdded = (_, f, gone) => { s.rooms.add(gone); s.arrive = f; return () => s.rooms.delete(gone); };
export const onChildChanged = () => () => {}, onChildRemoved = onChildChanged;
`;
const cdn = "data:text/javascript," + encodeURIComponent(fake) + "//";
const settle = () => new Promise(r => setTimeout(r, 20));
const state = globalThis.LIVE_FAKE = {};
const open = (over = {}) => {
  Object.assign(state, { up: true, deny: false, hang: false, offline: false, data: new Map(), gone: new Set(), connected: new Set(), rooms: new Set() }, over);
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

test("refused after it was open, the channel closes once and hands over to the Firestore presence", async (t) => {
  t.mock.method(console, "warn", () => {});
  const enter = async () => {
    const ch = await open(), seen = { down: 0 };
    ch.onDown(() => { seen.down++; seen.peers = ch.peers(); });
    ch.join("note"); await settle();
    state.arrive({ key: "bia", val: () => ({ n: "Bia", b: 1, o: 0 }) });
    assert.equal(ch.peers().length, 1);
    return { ch, seen };
  };
  // the room refuses what the check at the start could write
  const wrote = await enter(); state.deny = true;
  wrote.ch.caret(2, 0); wrote.ch.pointer([{ block: 1, x: 1, y: 1 }]); await settle();
  // the server ends the listening
  const read = await enter(); for (const gone of [...state.rooms]) gone(new Error("denied")); await settle();
  // refused already on the way in, and on another note later
  const other = await enter(); state.deny = true; other.ch.join("other"); await settle();
  for (const { ch, seen } of [wrote, read, other]) {
    assert.deepEqual([seen.down, seen.peers, ch.peers()], [1, [], []]);
    ch.caret(5, 5); ch.join("again"); await settle();
    assert.equal(seen.down, 1);
  }
  assert.equal(state.offline, true);
  assert.equal(state.rooms.size, 0);
});

test("a write that lost the race with the server's clean-up does not close the channel", async () => {
  const ch = await open(); let down = 0; ch.onDown(() => down++);
  ch.join("note"); await settle();
  state.data.clear(); // dropped by the server, the socket already back
  ch.caret(9, 2); await settle();
  assert.deepEqual([mine(), down], [[{ n: "Ana", b: 9, o: 2 }], 0]);
});

test("the access list has the active members only, and is written whole", async (t) => {
  const members = [{ email: "Ana.Lima@example.com", active: true }, { email: "bia@example.com", active: false }, { email: "caio@example.com" }, { email: "bad/key@example.com", active: true }];
  assert.deepEqual(accessOf(members), { "ana,lima@example,com": true });
  let status = 204; const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => { seen.push([url, init]); return new Response(null, { status }); });
  await share({ databaseURL: "https://db.example", token: async () => "t&k", members });
  assert.deepEqual(seen, [["https://db.example/access.json?print=silent&auth=t%26k", { method: "PUT", body: '{"ana,lima@example,com":true}' }]]);
  status = 401;
  await assert.rejects(share({ databaseURL: "https://db.example", token: async () => "t", members }), /401/);
});

// The conditions as written in the rules, read as JavaScript: this checks their logic, not Firebase's own reading of them.
test("only active members read or write a room, and only an administrator writes the access list", () => {
  const { rules } = JSON.parse(readFileSync(new URL("../firebase/database.rules.json", import.meta.url), "utf8"));
  const data = { admins: { boss: true }, access: { "ana,lima@example,com": true } };
  const at = (v) => ({ child: (k) => at(v?.[k]), val: () => v ?? null, exists: () => v != null });
  const allowed = (rule, auth, $uid, next = { n: "x" }) => !!new Function("auth", "root", "newData", "$uid", `return ${rule.replaceAll(".replace(", ".replaceAll(")}`)(auth, at(data), at(next), $uid);
  const user = (uid, email) => ({ uid, token: { email } }), ana = user("ana", "Ana.Lima@example.com"), left = user("bia", "bia@example.com"), noMail = user("x", null), boss = user("boss", "boss@example.com");
  const room = rules.rooms.$room, write = room.$uid[".write"];
  assert.deepEqual([ana, left, noMail, null].map((a) => allowed(room[".read"], a)), [true, false, false, false]);
  assert.deepEqual([ana, left, noMail, null].map((a) => allowed(write, a, a?.uid)), [true, false, false, false]);
  assert.equal(allowed(write, ana, "bia"), false, "nobody writes for another");
  assert.equal(allowed(write, left, "bia", null), true, "who left can still take their own entry away");
  assert.deepEqual([boss, ana, null].map((a) => allowed(rules.access[".write"], a)), [true, false, false]);
  assert.ok(rules[".read"] === false && rules[".write"] === false && !rules.admins, "the rest is closed, the administrators' list too");
});
