import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import worker from "../api/worker.js";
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
export const set = async (path, v) => { if (s.hang) { s.hung = true; return new Promise(() => {}); } if (s.deny || !v.n) throw new Error("denied"); s.data.set(path, v); };
export const update = async (path, v) => { const next = { ...s.data.get(path), ...v }; if (!next.n) throw new Error("denied"); if (s.deny) throw new Error("denied"); s.data.set(path, next); };
export const remove = async (path) => { s.data.delete(path); };
export const onDisconnect = (path) => ({ remove: async () => { s.gone.add(path); }, cancel: async () => { s.gone.delete(path); } });
export const onChildAdded = (path, f, gone) => { if (path.startsWith("team/")) { s.meet = f; return () => {}; } s.rooms.add(gone); s.arrive = f; return () => s.rooms.delete(gone); };
export const onChildChanged = () => () => {}, onChildRemoved = (path, f) => { if (path.startsWith("team/")) s.part = f; return () => {}; };
`;
const cdn = "data:text/javascript," + encodeURIComponent(fake) + "//";
// a key lasts minutes: the page's timer for the next one must not hold the tests
const { setTimeout: wait } = globalThis;
globalThis.setTimeout = (f, ms, ...a) => { const h = wait(f, ms, ...a); if (ms > 30000) h.unref(); return h; };
const settle = () => new Promise(r => wait(r, 50));
const state = globalThis.LIVE_FAKE = {};
// The server is the real one, over a Firestore that has only `members`.
const env = { LIVE_SECRET: "a secret of the tests, long enough to be taken" };
const tokenOf = (uid, email) => ["{}", JSON.stringify({ user_id: uid, email }), "x"].map((p) => Buffer.from(p).toString("base64url")).join(".");
const ask = (token, over = env, method = "GET") => worker.fetch(new Request("https://docs.example/api/live", { method, headers: token ? { Authorization: `Bearer ${token}` } : {} }), over);
globalThis.fetch = async (url, init) => {
  if (url === "/api/live") { state.asked++; if (state.noServer) throw new TypeError("network"); return ask(init.headers.Authorization.slice(7), state.env); }
  const email = decodeURIComponent(/\/documents\/members\/([^/]+)$/.exec(url)[1]);
  return email in state.members ? Response.json({ fields: { active: { booleanValue: state.members[email] } } }) : new Response("{}", { status: 403 });
};
const open = (over = {}) => {
  Object.assign(state, { env, asked: 0, noServer: false, members: { "ana@example.com": true, "bia@example.com": true }, up: true, deny: false, hang: false, offline: false, hung: false, data: new Map(), gone: new Set(), connected: new Set(), rooms: new Set() }, over);
  return live({ app: {}, cdn, uid: "me", nick: "Ana", databaseURL: "https://example.invalid", token: async () => tokenOf("me", "Ana@example.com") });
};
const rooms = (at = "rooms") => [...state.data.keys()].filter((path) => path.startsWith(at + "/") && path.endsWith("/me")).map((path) => path.split("/")[1]);
const mine = (at = "rooms") => [...state.data].filter(([path]) => path.startsWith(at + "/") && path.endsWith("/me")).map(([, v]) => v);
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
  while (!state.hung) await new Promise(r => setImmediate(r)); // the clock moves only once the answer is being waited for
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

// Time in the hands of the test, at the start of a key's ten minutes.
const TURN = 600000, clock = (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 * TURN });
  // the hashes are made off this thread and take real time, which the mocked clock doesn't give
  const rest = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => wait(r, 5)); };
  return { rest, async pass(ms) { t.mock.timers.tick(ms); await rest(); } };
};
const enter = async (time, over) => {
  let ch; open(over).then((c) => { ch = c; }); await time.rest(); await time.pass(0);
  const seen = { down: 0 }; ch.onDown(() => seen.down++); ch.join("note"); await time.rest();
  return { ch, seen };
};
const arrive = (key, n) => state.arrive({ key, val: () => ({ n, b: 1, o: 0 }) });

test("only an active member gets the key, which changes every ten minutes", async (t) => {
  const time = clock(t); open(); await time.rest();
  const ana = tokenOf("ana", "Ana@example.com"), key = async () => (await ask(ana)).json();
  const first = await key();
  assert.match(first.key, /^[0-9a-f]{64}$/); assert.equal(first.left, TURN);
  await time.pass(TURN - 1000); assert.deepEqual(await key(), { key: first.key, left: 1000 });
  await time.pass(1000); assert.notEqual((await key()).key, first.key);
  state.members = { "ana@example.com": true, "left@example.com": false };
  assert.deepEqual(await Promise.all([ask(ana), ask(tokenOf("l", "left@example.com")), ask(tokenOf("s", "stranger@example.com")), ask(null), ask("x"), ask(ana, env, "POST"), ask(ana, {}), ask(ana, { LIVE_SECRET: "short" })].map(async (r) => (await r).status)),
    [200, 403, 403, 401, 401, 405, 503, 503]);
  assert.notEqual((await (await ask(ana, { LIVE_SECRET: "another secret of the tests, long enough too" })).json()).key, (await key()).key);
});

test("who is taken off the team loses the others within ten minutes, with no administrator around", async (t) => {
  const time = clock(t), { ch, seen } = await enter(time), before = rooms();
  arrive("bia", "Bia"); assert.equal(ch.peers().length, 1);
  state.members["ana@example.com"] = false; // straight in Firestore: nothing else is told
  await time.pass(TURN - 1); assert.equal(seen.down, 0);
  await time.pass(251); await time.rest();
  assert.deepEqual([seen.down, ch.peers(), state.offline, state.rooms.size], [1, [], true, 0]);
  // and the others are in a room that person can't name
  const { ch: bia } = await enter(time); assert.notEqual(rooms()[0], before[0]); bia.join(""); await time.rest();
});

test("the active ones move to the next room together, still drawn, and who does not come is dropped", async (t) => {
  const time = clock(t), { ch, seen } = await enter(time); ch.caret(3, 7); await time.rest();
  const before = rooms(); assert.equal(before.length, 1); assert.match(before[0], /^[0-9a-f]{64}$/);
  arrive("bia", "Bia"); arrive("caio", "Caio");
  await time.pass(TURN + 250);
  assert.equal(rooms().length, 1); assert.notEqual(rooms()[0], before[0]);
  assert.deepEqual(mine(), [{ n: "Ana", b: 3, o: 7 }]);
  assert.equal(ch.peers().length, 2); arrive("bia", "Bia");
  await time.pass(5000);
  assert.deepEqual([ch.peers().map((p) => p.uid), seen.down], [["bia"], 0]);
  await time.pass(TURN); assert.equal(seen.down, 0); assert.equal(rooms().length, 1);
});

test("without the next key nothing is read or written past the time, and it is asked for again", async (t) => {
  const time = clock(t), { ch, seen } = await enter(time); arrive("bia", "Bia");
  state.noServer = true; await time.pass(TURN + 250);
  assert.deepEqual([ch.peers(), mine(), state.rooms.size, seen.down], [[], [], 0, 0]);
  ch.caret(8, 1); await time.rest(); assert.deepEqual(mine(), []);
  state.noServer = false; await time.pass(5000);
  assert.deepEqual([mine(), seen.down], [[{ n: "Ana", b: 8, o: 1 }], 0]);
  state.noServer = true; await time.pass(TURN); for (const s of [5, 10, 15]) await time.pass(s * 1000);
  assert.equal(seen.down, 1);
});

test("who is around and on which note goes through the channel too, with another tab of the same person", async (t) => {
  const time = clock(t), { ch, seen } = await enter(time); let told = 0; ch.onPeople(() => told++);
  ch.here("Lib/Plano", "Plano", "uma linha"); await time.rest();
  assert.deepEqual(mine("team"), [{ n: "Ana", i: "Lib/Plano", t: "Plano", s: "uma linha" }]);
  state.meet({ key: "bia", val: () => ({ n: "Bia", i: "Lib/Ata", t: "Ata" }) }); state.meet({ key: "x", val: () => ({ n: 5 }) }); state.meet({ key: "me", val: () => ({ n: "Ana" }) });
  assert.deepEqual(ch.people().map((p) => [p.uid, p.nick, p.noteId, p.noteTitle, p.snippet]), [["bia", "Bia", "Lib/Ata", "Ata", ""]]);
  assert.ok(told >= 2);
  state.data.delete(`team/${rooms("team")[0]}/me`); state.part({ key: "me" }); await time.rest();
  assert.equal(mine("team").length, 1, "the other tab closed, this one stays");
  const before = rooms("team")[0]; await time.pass(TURN + 250);
  assert.notEqual(rooms("team")[0], before); assert.deepEqual(mine("team")[0].t, "Plano");
  state.part({ key: "bia" }); assert.deepEqual([ch.people(), seen.down], [[], 0]);
});

test("a computer back from sleep does not write in the old room", async (t) => {
  const time = clock(t), { ch } = await enter(time), before = rooms()[0];
  t.mock.timers.setTime(1000 * TURN + 3 * TURN); // the clock went on, the timers did not
  state.data.clear(); state.asked = 0; ch.caret(2, 2); await time.rest();
  assert.equal(state.asked, 1); assert.equal(rooms().length, 1); assert.notEqual(rooms()[0], before);
});

test("without a key from the server, the Firestore presence is used and the database is not touched", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const over of [{ env: {} }, { noServer: true }, { members: { "ana@example.com": false } }]) {
    assert.equal(await open(over), null); assert.equal(state.data.size, 0);
  }
});

// The conditions as written in the rules, read as JavaScript: this checks their logic, not Firebase's own reading of them.
test("the rules take only the team, in the server's rooms, each person's own entry, and list nothing", () => {
  const { rules } = JSON.parse(readFileSync(new URL("../firebase/database.rules.json", import.meta.url), "utf8"));
  const members = { "ana@ex,com": { active: true, role: "editor" }, "ver@ex,com": { active: true, role: "viewer" }, "off@ex,com": { active: false, role: "editor" } };
  const node = (v) => ({ val: () => v ?? null, exists: () => v != null, child: (k) => node(v?.[k]) });
  // (Firebase's replace takes every match; JavaScript's needs replaceAll for that)
  const allowed = (rule, auth, room, $uid, next) => { try { return new Function("auth", "$room", "$uid", "root", "newData", `return ${rule.replaceAll(".replace(", ".replaceAll(")}`)(auth, { matches: (r) => r.test(room) }, $uid, node({ members }), node(next)) === true; } catch { return false; } };
  const who = (uid, verified = true) => ({ uid, token: { email: `${uid}@ex.com`, email_verified: verified } }), name = "0a".repeat(32), entry = { n: "x" };
  const ana = who("ana");
  for (const room of [rules.rooms.$room, rules.team.$room]) {
    const write = (auth, $uid = auth?.uid, at = name, next = entry) => allowed(room.$uid[".write"], auth, at, $uid, next);
    assert.deepEqual([[ana, name], [null, name], [ana, "note"], [ana, name + "0"]].map(([a, r]) => allowed(room[".read"], a, r)), [true, false, false, false]);
    // the team writes, a reader of it too
    assert.deepEqual([write(ana), write(who("ver"))], [true, true]);
    // nobody else does: not signed up only, switched off, e-mail not confirmed, no e-mail, no account
    assert.deepEqual([who("fora"), who("off"), who("ana", false), { uid: "ana", token: {} }, null].map((a) => write(a, a?.uid ?? "ana")), [false, false, false, false, false]);
    // never someone else's entry, nor a room of another shape
    assert.deepEqual([write(ana, "ver"), write(ana, "ana", "note")], [false, false]);
    // one's own entry is always taken away, or it would stay behind who was just switched off
    assert.deepEqual([write(who("off"), "off", name, null), write(who("off"), "ana", name, null)], [true, false]);
  }
  assert.ok(rules[".read"] === false && rules[".write"] === false && !rules.rooms[".read"] && !rules.team[".read"] && Object.keys(rules).join() === ".read,.write,members,state,files,rooms,team");
});
