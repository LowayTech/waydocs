// The notes on the Realtime Database: node --test loway/tests/notes.test.mjs. Every test of sync.test.mjs runs here too,
// over this database in place of Firestore.
import test from "node:test"; import assert from "node:assert/strict"; import { createHash } from "node:crypto";
import { agree, follow, heavy, home, migrate, mirror, missing, pack, rest, store, unpack } from "../web/loway-notes.js"; import { b64, filesSync } from "../web/loway-sync.js";
import { database, enroll, person } from "./rtdb.mjs";

const id = (p) => createHash("sha1").update(p).digest("hex"), b = (s) => b64(new TextEncoder().encode(s)), text = (d) => new TextDecoder().decode(Uint8Array.from(atob(d), (c) => c.charCodeAt(0)));
const file = (path, s, x = {}) => ({ path, dir: false, deleted: false, data: b(s), by: "ana", byUid: "ana", ...x }), ana = person("ana", "admin"), bia = person("bia"), leo = person("leo", "viewer"), ex = person("ex", "editor", false);
let clock = 0;

globalThis.NOTES = (wait) => {
  const pages = new Set(), heard = new Map(), docs = new Map();
  const tell = (ids) => { for (const p of pages) { const c = ids.map((k) => { const d = docs.get(k); return { type: "modified", doc: { data: () => d } }; }); if (!wait) p(c); else heard.set(p, (heard.get(p) ?? Promise.resolve()).then(wait).then(() => { if (pages.has(p)) p(c); })); } };
  // `docs` is what the tests look at and change; the database reads its files from there
  const db = database({ now: () => ++clock, told: (ids) => { for (const k of ids) docs.set(k, { ...unpack(db.tree.files[k]), v: db.tree.files[k].v }); tell(ids); } }); db.name = (k) => id(k);
  db.tree.files = new Proxy({}, { get: (o, k) => { const d = docs.get(k); return o[k] ?? (d && { ...pack(d, d.v ?? 1), ts: d.ts.toMillis() }); }, set: (o, k, v) => { o[k] = v; return true; } });
  const fs = { doc: (_, __, k) => k, serverTimestamp: () => { const n = ++clock; return { toMillis: () => n }; }, writeBatch: () => { const l = []; return { set: (k, d) => l.push([k, d]), commit: async () => { await 0; for (const [k, d] of l) docs.set(k, d); tell(l.map(([k]) => k)); } }; } };
  const live = () => Object.fromEntries([...docs.values()].filter((d) => !d.deleted && !d.dir).map((d) => [d.path, text(d.data)]).sort());
  const s = { docs, pages, live, get fs() {
    const known = new Map(), ask = async (...a) => { if (s.refuse) throw Object.assign(new Error("x"), { code: "unavailable" }); const uid = Object.values(a[1]?.body ?? {})[0]?.byUid ?? "ana", p = person(uid); enroll(db, p); const r = await db.ask(p)(...a); if (wait) await wait(); return r; };
    return store({ ask, fs, db: 0, known, pause: 1 });
  } };
  return s;
};
await import("./sync.test.mjs");

test("text is kept as text, and anything else comes back byte for byte", () => {
  for (const s of ["", "olá\r\n", "\ufeffcom marca", "a\0b", "😀"]) { const p = pack(file("W/a.md", s), 1); assert.equal(p.t, s); assert.equal(unpack({ ...p, ts: 5 }).data, b(s)); }
  const odd = b64(new Uint8Array([255, 0, 200])), p = pack(file("W/a.md", "", { data: odd }), 2); assert.equal(p.t, undefined); assert.equal(unpack(p).data, odd);
  assert.ok(heavy("W/.assets/Foto.PNG") && heavy("W/t.sqlite") && !heavy("W/a.md") && !heavy("W/quadro.excalidraw") && !heavy("W/pasta"));
});
test("who may read and write, by the rules", async () => {
  const db = database(); enroll(db, ana, bia, leo, ex); const put = (p, f, v = 1) => db.ask(p)("files", { method: "PATCH", body: { [id(f.path)]: pack({ ...f, byUid: p?.uid ?? "x" }, v) } }), no = { code: "permission-denied" };
  await put(ana, file("W/a.md", "1")); await put(bia, file("W/a.md", "2"), 2);
  for (const p of [leo, ex, person("fora"), null]) await assert.rejects(put(p, file("W/a.md", "3"), 3), no);
  await assert.rejects(put(bia, file("W/a.md", "3"), 2), no); await assert.rejects(put(bia, file("W/a.md", "3"), 4), no);
  await assert.rejects(db.ask(bia)("files", { method: "PATCH", body: { [id("W/a.md")]: pack(file("W/a.md", "3"), 3) } }), no); // in ana's name
  await assert.rejects(db.ask(ana)("files", { method: "PATCH", body: { [id("W/a.md")]: null } }), no);
  for (const p of [ana, bia, leo]) assert.equal((await db.ask(p)(`files/${id("W/a.md")}`)).t, "2");
  for (const p of [ex, person("fora"), null]) await assert.rejects(db.ask(p)("files"), no);
  await assert.rejects(mirror(db.ask(bia), "bia.x@exemplo.com", { active: true, role: "admin" }), no); await assert.rejects(mirror(db.ask(ana), ana.email, null), no);
  await mirror(db.ask(ana), "Leo.X@exemplo.com", null); await assert.rejects(db.ask(leo)("files"), no);
  await assert.rejects(db.ask(bia)("state/notes", { method: "PUT", body: { by: "bia" } }), no);
});
test("an account made with a member's e-mail, never confirmed, gets nothing", async () => {
  const db = database(), no = { code: "permission-denied" }; enroll(db, ana, bia); await db.ask(ana)("files", { method: "PATCH", body: { [id("W/a.md")]: pack(file("W/a.md", "1"), 1) } });
  for (const verified of [false, undefined, "true"]) {
    const thief = db.ask({ ...ana, uid: "ladrao", verified });
    for (const p of ["files", `files/${id("W/a.md")}`, "members", "members/ana,x@exemplo,com"]) await assert.rejects(thief(p), no, p);
    await assert.rejects(thief("files", { method: "PATCH", body: { [id("W/b.md")]: pack(file("W/b.md", "x", { byUid: "ladrao" }), 1) } }), no);
    await assert.rejects(mirror(thief, bia.email, null), no); await assert.rejects(thief("state/notes", { method: "PUT", body: { by: "ladrao" } }), no);
  }
  assert.equal((await db.ask(ana)(`files/${id("W/a.md")}`)).t, "1");
});
test("the copy of the members is put right by Firestore's list", async () => {
  const db = database(); enroll(db, ana, bia, leo, ex); const me = { uid: "ana", mail: ana.email }, list = (...p) => p.map((x) => ({ email: x.email, ...x.member }));
  const off = { ...bia, member: { ...bia.member, active: false } }, nova = person("nova", "viewer");
  assert.equal(await agree({ ask: db.ask(ana), me, people: list(ana, off, leo, nova) }), 3); await assert.rejects(db.ask(bia)("files"), { code: "permission-denied" });
  assert.deepEqual(Object.keys(db.tree.members).sort(), [ana, bia, leo, nova].map((p) => p.email.replaceAll(".", ",")).sort());
  assert.equal(await agree({ ask: db.ask(ana), me, people: list(ana, off, leo, nova) }), 0); assert.equal(await agree({ ask: db.ask(ana), me, people: [] }), 0);
  assert.equal(await db.ask(leo)("members/leo,x@exemplo,com").then((m) => m.role), "viewer"); await assert.rejects(db.ask(leo)("members"), { code: "permission-denied" });
});
test("a write over an older reading is made again, and one without permission stops at once", async () => {
  const db = database(), known = new Map(); enroll(db, ana, leo); const k = id("W/a.md"), s = store({ ask: db.ask(ana), known, pause: 1 });
  const add = (w) => s.runTransaction(0, async (t) => { const d = await t.get(k); t.set(k, file("W/a.md", (d.exists() ? text(d.data().data) : "") + w)); });
  await Promise.all(["a", "b", "c", "d"].map(add)); assert.equal([...db.tree.files[k].t].sort().join(""), "abcd"); assert.equal(db.tree.files[k].v, 4); assert.equal(known.get(k), 4);
  known.clear(); const w = s.writeBatch(); w.set(k, file("W/a.md", "novo")); await w.commit(); assert.equal(db.tree.files[k].t, "novo");
  db.refused = 0; const r = store({ ask: db.ask(leo), pause: 1 }).writeBatch(); r.set(id("W/b.md"), file("W/b.md", "x", { byUid: "leo" })); await assert.rejects(r.commit(), { code: "permission-denied" }); assert.equal(db.refused, 1);
});
test("REST: the address, the sign-in and the codes", async () => {
  let got, status = 200; const ask = rest({ url: "https://b", token: async () => "T", fetch: async (u, o) => { got = [u, o]; if (!status) throw new Error("rede"); return { status, ok: status < 300, json: async () => 1 }; } });
  assert.equal(await ask("members/a+b#c@x,com"), 1); assert.equal(got[0], "https://b/members/a%2Bb%23c%40x%2Ccom.json?auth=T"); assert.equal(got[1].body, undefined);
  await ask("members/a", { method: "PUT", body: null }); assert.equal(got[1].body, "null");
  for (const [n, code] of [[401, "permission-denied"], [402, "resource-exhausted"], [503, "unavailable"], [0, "unavailable"]]) { status = n; await assert.rejects(ask("files"), { code }); }
});
test("opening takes the kept copy, then what changed, a write's files together", async () => {
  const on = {}, box = { docs: new Map([["a", { path: "a", v: 3, t: "velho", ts: 9e8 }]]), point: 9e8, async all() { return { docs: [...this.docs], point: this.point }; }, async put(l, p) { for (const [k, d] of l) this.docs.set(k, d); this.point = p; } };
  let from; const rt = { ref: () => 0, orderByChild: () => 0, startAt: (n) => (from = n), query: () => 0, onChildAdded: (_, f) => (on.add = f, () => {}), onChildChanged: (_, f) => (on.change = f, () => {}), onValue: (_, f) => (on.value = f, () => {}) };
  const got = [], known = new Map(); let ready = 0, snap = (key, v) => ({ key, val: () => v }), tick = () => new Promise((r) => setTimeout(r, 5));
  await follow({ rt, box, known, take: (l) => got.push(l.map((c) => text(c.doc.data().data))), ready: () => ready++, fail: assert.fail });
  assert.deepEqual([got, ready, from], [[["velho"]], 1, 9e8 - 600000]);
  on.add(snap("a", { path: "a", v: 4, t: "novo", ts: 9e8 + 1 })); on.add(snap("b", { path: "b", v: 1, t: "outro", ts: 9e8 + 2 })); await tick(); assert.equal(got.length, 1);
  on.value(); assert.deepEqual(got[1], ["novo", "outro"]); on.change(snap("a", { path: "a", v: 5, t: "1", ts: 9e8 + 3 })); on.change(snap("b", { path: "b", v: 2, t: "2", ts: 9e8 + 3 })); await tick();
  assert.deepEqual(got[2], ["1", "2"]); assert.deepEqual([known.get("a"), known.get("b"), ready, box.point, box.docs.get("a").t], [5, 2, 1, 9e8 + 3, "1"]);
});
test("where the notes are, and where they were when there is no answer", async () => {
  const m = new Map(), storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, db = database(); enroll(db, ana);
  db.down = true; assert.equal(await home({ ask: db.ask(ana), storage }), "firestore"); db.down = false; assert.equal(await home({ ask: db.ask(ana), storage }), "firestore");
  db.tree.state.notes = { at: 1 }; assert.equal(await home({ ask: db.ask(ana), storage }), "notes"); db.down = true; assert.equal(await home({ ask: db.ask(ana), storage }), "notes");
});
test("the move copies, checks, and brings what was written meanwhile", async () => {
  const db = database(); db.tree.members[ana.email.replaceAll(".", ",")] = ana.member; let n = 0; const old = new Map(), at = (ms) => ({ toMillis: () => ms }), put = (f) => old.set(id(f.path), { ...f, ts: at(++n) });
  put(file("W", "", { dir: true })); put(file("W/a.md", "um\ndois\n")); put(file("W/f.png", "x")); put(file("W/morta.md", "", { deleted: true, to: "W/a.md" })); put(file("W/t.md", "vai\n")); for (let i = 0; i < 450; i++) put(file(`W/n${i}.md`, "n" + i));
  let calls = 0; const changes = async (ms) => {
    const l = [...old].filter(([, f]) => f.ts.toMillis() > ms); calls++;
    if (calls === 1) put(file("W/a.md", "um\ndois\ndurante\n")); // seen by the second look
    if (db.tree.state.notes) return [...old].filter(([, f]) => f.ts.toMillis() > ms); return l;
  };
  const me = { uid: "ana", mail: ana.email }, people = [ana, bia, leo].map((p) => ({ email: p.email, ...p.member })), real = db.ask(ana);
  const ask = async (p, o, q) => { const r = await real(p, o, q); if (p === "state/notes" && o) { // someone still on the old one, and someone already here
    put(file("W/a.md", "um velho\ndois\ndurante\n")); put(file("W/nova.md", "nova\n")); put(file("W/t.md", "", { deleted: true })); await db.ask(bia)("files", { method: "PATCH", body: { [id("W/a.md")]: pack(file("W/a.md", "um\ndois novo\ndurante\n", { byUid: "bia" }), db.tree.files[id("W/a.md")].v + 1), [id("W/t.md")]: pack(file("W/t.md", "vai ficar\n", { byUid: "bia" }), 2) } }); } return r; };
  const r = await migrate({ ask, me, people, changes, settle: 1 }), f = (p) => db.tree.files[id(p)];
  assert.equal(r.files, 452); assert.equal(f("W/a.md").t, "um velho\ndois novo\ndurante\n"); assert.equal(f("W/nova.md").t, "nova\n"); assert.equal(f("W/t.md").t, "vai ficar\n");
  assert.ok(f("W").dir && f("W/morta.md").deleted && f("W/morta.md").to === "W/a.md" && !f("W/f.png") && db.tree.state.notes); assert.equal(f("W/n449.md").t, "n449");
  assert.deepEqual(Object.keys(db.tree.members).length, 3); assert.equal(old.size, 456);
  await assert.rejects(migrate({ ask, me, people, changes, settle: 1 }), /já foram movidas/);
});
test("a file that can't be read stays where it is and does not stop the move", async () => {
  const db = database(); enroll(db, ana); const old = [["W/a.md", "certo"], ["W/b.md", "bom"]].map(([p, s], i) => [id(p), { ...file(p, s), ts: { toMillis: () => i + 1 } }]);
  for (const [k, x] of [["c", { data: "%%%" }], ["d", { data: 5 }], ["e", { path: 7 }]]) old.push([id(k), { ...file(`W/${k}.md`, "x"), ts: { toMillis: () => 9 }, ...x }]);
  const r = await migrate({ ask: db.ask(ana), me: { uid: "ana", mail: ana.email }, people: [], changes: async (ms) => old.filter(([, f]) => f.ts.toMillis() > ms), settle: 1 });
  assert.equal(r.files, 2); assert.deepEqual(Object.values(db.tree.files).map((f) => f.t).sort(), ["bom", "certo"]); assert.ok(db.tree.state.notes);
});
test("one odd member or file does not have the whole move refused", async () => {
  const db = database(); enroll(db, ana); const at = { toMillis: () => 1 }, far = `W/${"x".repeat(1100)}.md`, mail = (n) => `${n}@exemplo.com`;
  const people = [{ email: ana.email, ...ana.member }, { email: mail("sem"), active: true }, { email: mail("maiuscula"), active: true, role: "Editor", name: 5 }, { email: mail("a#b"), active: true, role: "editor", name: "x" }];
  const docs = [[id("W/a.md"), { ...file("W/a.md", "certo"), ts: at }], ["W__velho", { ...file("W/velho.md", "x"), ts: at }], [id(far), { ...file(far, "x"), ts: at }]];
  const r = await migrate({ ask: db.ask(ana), me: { uid: "ana", mail: ana.email }, people, changes: async (ms) => ms ? [] : docs, settle: 1 });
  assert.deepEqual([r.files, r.left], [1, ["W/velho.md", far]]); assert.ok(db.tree.state.notes);
  assert.deepEqual(db.tree.members["sem@exemplo,com"], { active: true, role: "viewer", name: "" }); assert.equal(db.tree.members["maiuscula@exemplo,com"].role, "viewer"); assert.equal(Object.keys(db.tree.members).length, 3);
  assert.equal(await agree({ ask: db.ask(ana), me: { uid: "ana", mail: ana.email }, people }), 0);
});
test("what is missing in the administrator's record is said in words, and nothing moves", async () => {
  const db = database(), me = { uid: "ana", mail: ana.email }, key = "ana,x@exemplo,com", go = () => migrate({ ask: db.ask(ana), me, people: [], changes: async () => assert.fail("nothing to read yet"), settle: 1 });
  await assert.rejects(go(), new RegExp(`Falta o seu cadastro.*${key}`));
  db.tree.members[key] = { ...ana.member, active: "true" }; await assert.rejects(go(), /active precisa ser true do tipo booleano. Agora é "true"/);
  db.tree.members[key] = { ...ana.member, role: "Admin" }; await assert.rejects(go(), /role precisa ser admin. Agora é "Admin"/);
  assert.match(await missing({ ask: db.ask({ ...ana, verified: false }), me }), /Publique as regras/);
  db.tree.members[key] = ana.member; assert.equal(await missing({ ask: db.ask(ana), me }), "");
});
test("a copy that doesn't match changes nothing", async () => {
  const db = database(); enroll(db, ana); const real = db.ask(ana), docs = [[id("W/a.md"), { ...file("W/a.md", "certo"), ts: { toMillis: () => 1 } }]];
  const ask = async (p, o) => { const r = await real(p, o); if (p === "files" && !o && r) Object.values(r)[0].t = "errado"; return r; };
  await assert.rejects(migrate({ ask, me: { uid: "ana", mail: ana.email }, people: [], changes: async (ms) => ms ? [] : docs, settle: 1 }), /não conferem/); assert.equal(db.tree.state.notes, undefined);
});

test("others writing the same note over and over is not a lack of permission", async () => {
  const db = database(); enroll(db, ana, bia); const k = id("W/a.md"), ask = db.ask(ana), other = db.ask(bia); let v = 0;
  const theirs = () => other("files", { method: "PATCH", body: { [k]: pack(file("W/a.md", "b", { by: "bia", byUid: "bia" }), ++v) } });
  await theirs();
  // bia gets in first, every time
  const s = store({ ask: async (...a) => { if (a[1]?.method === "PATCH") await theirs(); return ask(...a); }, pause: 0 });
  await assert.rejects(s.runTransaction(0, async (tx) => { await tx.get(k); tx.set(k, file("W/a.md", "a")); }), { code: "aborted" });
});

test("a write that lost the race is sent again without a warning, one that never gets through is said", async () => {
  let lost = 3; const said = [], sent = [];
  const fs = { doc: (_, __, k) => k, serverTimestamp: () => 0, writeBatch: () => ({ set() {}, commit: async () => {} }), runTransaction: async (_, f) => { if (lost-- > 0) throw Object.assign(new Error("x"), { code: "aborted" }); return f({ get: async () => ({ exists: () => false }), set: (k, d) => sent.push(d.path) }); } };
  const y = filesSync({ db: 0, fs, uid: "ana", nick: "ana", inbox: () => [], give() {}, idOf: async (p) => id(p), wait: 0, again: 5, onStuck: (x) => said.push(x.error?.code ?? null) });
  const type = async (t) => { y.push([{ path: "W/a.md", dir: false, bytes: new TextEncoder().encode(t) }]); await y.idle(); await new Promise((r) => setTimeout(r, 1500)); };
  await type("um"); assert.deepEqual([sent, said], [["W/a.md"], []]);
  lost = 12; await type("dois"); assert.ok(said.includes("aborted")); assert.equal(said.at(-1), null); assert.equal(sent.length, 2);
});
